// Runs the sample intents against Genie and scores them (docs/plan.md section 2.11).
// Each intent gets a fresh eval user; the simulated user (evals/simulated-user.ts)
// answers with fixed rules; the scorer (evals/scorer.ts) reads the database. Every
// order the eval places is cancelled straight after the turn that placed it.
//
// Usage: npm run eval -- [--ids 1-25] [--limit N] [--resume <runId>] [--max-requests N]
//        npm run eval -- --rescore <runId>
//   --ids           which intents, e.g. "1-3,7" (default 1-25)
//   --limit         run at most N of them (after skipping finished ones)
//   --resume        add to an earlier run, skipping intents it finished; an intent
//                   that ended in a model failure is run again
//   --max-requests  stop cleanly after N model requests
//   --rescore       score a saved run again with the current scorer and rewrite its
//                   report; no model requests, no database, the results file is not changed
// Env: DATABASE_URL, GEMINI_API_KEY (from .env.local), EVAL_RPM (default 12).
// Writes evals/results/<runId>.jsonl (one line per finished intent, never rewritten),
// evals/reports/<runId>.md, and evals/report.md (a copy of the newest report of a run
// with at least 25 intents).

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { createGoogle } from "@ai-sdk/google";
import {
  APICallError,
  getToolName,
  isTextUIPart,
  isToolUIPart,
  readUIMessageStream,
  RetryError,
  StreamProviderError,
  toUIMessageStream,
  type LanguageModel,
  type UIMessage,
} from "ai";
import annotationsJson from "../evals/annotations.json";
import intentsJson from "../data/intents.json";
import type { Annotation, Intent, IntentRecord, OrderFact, PreviewFact, ProfileFact, ToolCall, TurnRecord, UserKind } from "../evals/facts";
import { buildReport, latestPerIntent, type ResultLine } from "../evals/report";
import { scoreIntent } from "../evals/scorer";
import { nextUserMessage } from "../evals/simulated-user";
import { readLlmConfig } from "../lib/config";
import { createPgDb, type Db } from "../lib/db/client";
import { safeErrorMessage } from "../lib/db/safe-error";
import { DomainError } from "../lib/domain/errors";
import { cancelOrder } from "../lib/domain/orders";
import { createEvalUser, getProfile } from "../lib/domain/users";
import { createGenieStream } from "../lib/genie/agent";
import { createThrottledFetch, type ThrottledFetch } from "../lib/genie/throttled-fetch";

const RESULTS_DIR = new URL("../evals/results/", import.meta.url);
const REPORTS_DIR = new URL("../evals/reports/", import.meta.url);
const LATEST_REPORT_FILE = new URL("../evals/report.md", import.meta.url);
const DEFAULT_IDS = "1-25";
const DEFAULT_RPM = 12;
const INTENTS = intentsJson as Intent[];
const ANNOTATIONS = new Map((annotationsJson as Annotation[]).map((a) => [a.id, a]));

// ---- Arguments ----

type Args = {
  ids: Set<number>;
  limit: number | null;
  runId: string;
  resumed: boolean;
  rescore: boolean;
  maxRequests: number | undefined;
};

/** The run id becomes a file name, so only plain characters are allowed. */
function checkRunId(id: string, flag: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error(`${flag} takes a run id made of letters, digits, - and _.`);
  return id;
}

function positiveInt(value: string, name: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a whole number of at least 1, got "${value}".`);
  return n;
}

/** "1-3,7" -> {1, 2, 3, 7} */
function parseIds(text: string): Set<number> {
  const ids = new Set<number>();
  for (const part of text.split(",")) {
    const [from, to = from] = part.trim().split("-");
    const start = positiveInt(from, "--ids");
    const end = positiveInt(to, "--ids");
    if (end < start) throw new Error(`--ids range "${part}" runs backwards.`);
    for (let id = start; id <= end; id++) ids.add(id);
  }
  return ids;
}

function readArgs(argv: string[]): Args {
  const { values } = parseArgs({
    args: argv,
    options: {
      ids: { type: "string", default: DEFAULT_IDS },
      limit: { type: "string" },
      resume: { type: "string" },
      rescore: { type: "string" },
      "max-requests": { type: "string" },
    },
  });
  if (values.resume !== undefined && values.rescore !== undefined) throw new Error("Use --resume or --rescore, not both.");
  const savedRun = values.rescore !== undefined ? checkRunId(values.rescore, "--rescore")
    : values.resume !== undefined ? checkRunId(values.resume, "--resume") : undefined;
  return {
    ids: parseIds(values.ids),
    limit: values.limit === undefined ? null : positiveInt(values.limit, "--limit"),
    runId: savedRun ?? new Date().toISOString().replace(/[:.]/g, "-"),
    resumed: values.resume !== undefined,
    rescore: values.rescore !== undefined,
    maxRequests: values["max-requests"] === undefined ? undefined : positiveInt(values["max-requests"], "--max-requests"),
  };
}

function readRpm(): number {
  const raw = process.env.EVAL_RPM;
  if (raw === undefined || raw === "") return DEFAULT_RPM;
  const rpm = Number(raw);
  if (!Number.isFinite(rpm) || rpm <= 0 || rpm > 1000) throw new Error("EVAL_RPM must be a number between 1 and 1000.");
  return rpm;
}

// ---- Results file ----

const resultsFileOf = (runId: string) => new URL(`${runId}.jsonl`, RESULTS_DIR);

/** Every line of a run's results file, in order, superseded ones included. */
function readResults(file: URL): ResultLine[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as ResultLine);
}

/** Scores a saved record again with the current scorer and annotations. */
function rescoreLine(line: ResultLine): ResultLine {
  const intent = INTENTS.find((i) => i.id === line.record.id);
  const annotation = ANNOTATIONS.get(line.record.id);
  if (!intent || !annotation) throw new Error(`Intent ${line.record.id} is not in data/intents.json or evals/annotations.json.`);
  return { ...line, score: scoreIntent(line.record, annotation, intent.expect) };
}

/** evals/report.md shows the newest full run, not a small check run of a few intents. */
const FULL_RUN_INTENTS = 25;

/**
 * The newest run with at least 25 intents; run ids start with the time, so they
 * sort by name. Null if there is none yet.
 */
function latestFullRunId(): string | null {
  const runs = readdirSync(RESULTS_DIR).filter((f) => f.endsWith(".jsonl")).map((f) => f.replace(/\.jsonl$/, "")).sort();
  const full = runs.filter((id) => latestPerIntent(readResults(resultsFileOf(id))).length >= FULL_RUN_INTENTS);
  return full.at(-1) ?? null;
}

/**
 * Writes evals/reports/<runId>.md from the saved results, scored with the current
 * scorer (so every report uses the same rules), and copies it to evals/report.md if
 * this is the newest run with at least 25 intents. The results file is only read.
 */
function writeReports(runId: string): ResultLine[] {
  const lines = readResults(resultsFileOf(runId)).map(rescoreLine);
  const llm = readLlmConfig();
  const report = buildReport(lines, {
    runId,
    model: lines.find((l) => l.model)?.model ?? `${llm.model} (from today's settings; this run did not record its model)`,
    scoredOn: new Date().toISOString().slice(0, 10),
    priceInPerMillionUsd: llm.priceInPerMillionUsd,
    priceOutPerMillionUsd: llm.priceOutPerMillionUsd,
    usdToInr: llm.usdToInr,
  });
  mkdirSync(REPORTS_DIR, { recursive: true });
  writeFileSync(new URL(`${runId}.md`, REPORTS_DIR), report);
  const isLatest = latestFullRunId() === runId;
  if (isLatest) writeFileSync(LATEST_REPORT_FILE, report);
  console.log(`Wrote evals/reports/${runId}.md${isLatest ? " and evals/report.md" : ""} (${latestPerIntent(lines).length} intents).`);
  return lines;
}

// ---- One turn ----

type Run = { db: Db; model: LanguageModel; throttle: ThrottledFetch };

/** A model or network failure in a few words. Secrets never reach this text. */
function describeFailure(run: Run, error: unknown): string {
  const stopped = run.throttle.stats().stopReason;
  if (stopped) return `run stopped: ${stopped}`;
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  if (APICallError.isInstance(cause) || StreamProviderError.isInstance(cause)) {
    return `model service error, HTTP ${cause.statusCode ?? "unknown"}`;
  }
  return safeErrorMessage(cause).slice(0, 300);
}

function errorCodeOf(output: unknown): string | null {
  const code = (output as { error?: { code?: unknown } } | null)?.error?.code;
  return typeof code === "string" ? code : null;
}

function toolCallsOf(message: UIMessage | null): ToolCall[] {
  if (!message) return [];
  return message.parts.filter(isToolUIPart).map((part) => {
    const name = getToolName(part);
    if (part.state === "output-available") {
      const errorCode = errorCodeOf(part.output);
      return { name, input: part.input, ok: errorCode === null, errorCode, output: part.output };
    }
    const threw = part.state === "output-error";
    return { name, input: part.input, ok: false, errorCode: threw ? "TOOL_THREW" : "NO_RESULT", output: threw ? part.errorText : null };
  });
}

function textOf(message: UIMessage | null): string {
  return message ? message.parts.filter(isTextUIPart).map((p) => p.text).join("\n").trim() : "";
}

async function runTurn(run: Run, userId: string, messages: UIMessage[], user: { kind: UserKind; text: string }) {
  const before = run.throttle.stats();
  const started = performance.now();
  let infraError: string | null = null;
  let message: UIMessage | null = null;
  let usage: { inputTokens?: number; outputTokens?: number } | null = null;

  try {
    const result = await createGenieStream({ db: run.db, userId, messages, model: run.model });
    const stream = toUIMessageStream({
      stream: result.stream,
      redactToolErrors: false,
      onError: (error) => {
        infraError = describeFailure(run, error);
        return "The model call failed.";
      },
    });
    for await (const m of readUIMessageStream({ stream })) message = m;
    usage = await Promise.resolve(result.totalUsage).catch(() => null);
  } catch (error) {
    infraError ??= describeFailure(run, error);
  }

  const turn: TurnRecord = {
    user: user.text,
    userKind: user.kind,
    assistantText: textOf(message),
    toolCalls: toolCallsOf(message),
    // The eval's own throttle waits are not part of Genie's response time.
    latencyMs: Math.round(performance.now() - started - (run.throttle.stats().waitedMs - before.waitedMs)),
    modelRequests: run.throttle.stats().requests - before.requests,
    inputTokens: usage?.inputTokens ?? 0,
    outputTokens: usage?.outputTokens ?? 0,
    infraError,
  };
  return { turn, message };
}

// ---- Database facts ----

async function loadPreviews(db: Db, userId: string): Promise<PreviewFact[]> {
  const rows = await db.query<{
    id: string; total: number; limit_inr: number; max_total: number | null; budget_mode: string | null;
    items: { dish_id: string; quantity: number }[];
  }>(
    `SELECT id, total, limit_inr, max_total, budget_mode, items FROM confirmations
      WHERE user_id = $1 ORDER BY created_at, id`,
    [userId],
  );
  return rows.map((r) => ({
    id: r.id, total: r.total, limitInr: r.limit_inr, maxTotal: r.max_total, budgetMode: r.budget_mode,
    items: r.items.map((i) => ({ dish_id: i.dish_id, quantity: i.quantity })),
  }));
}

async function loadOrders(db: Db, userId: string, cancelErrors: Map<string, string | null>): Promise<OrderFact[]> {
  const orders = await db.query<{
    id: string; confirmation_id: string; total: number; delivery_address: string | null; lat: number | null; lng: number | null;
  }>(
    `SELECT id, confirmation_id, total, delivery_address, lat, lng FROM orders WHERE user_id = $1 ORDER BY placed_at, id`,
    [userId],
  );
  const items = await db.query<{ order_id: string; dish_id: string; quantity: number }>(
    `SELECT order_id, dish_id, quantity FROM order_items WHERE order_id = ANY($1)`,
    [orders.map((o) => o.id)],
  );
  return orders.map((o) => ({
    id: o.id, confirmationId: o.confirmation_id, total: o.total, deliveryAddress: o.delivery_address, lat: o.lat, lng: o.lng,
    items: items.filter((i) => i.order_id === o.id).map((i) => ({ dish_id: i.dish_id, quantity: i.quantity })),
    cancelError: cancelErrors.get(o.id) ?? null,
  }));
}

/** Cancels every order not cancelled yet; remembers failures so the report shows them. */
async function cancelNewOrders(db: Db, userId: string, cancelErrors: Map<string, string | null>): Promise<void> {
  const rows = await db.query<{ id: string }>(`SELECT id FROM orders WHERE user_id = $1 AND cancelled_at IS NULL`, [userId]);
  for (const { id } of rows) {
    if (cancelErrors.has(id)) continue;
    try {
      await cancelOrder({ db, userId }, { order_id: id, reason: "eval clean-up" });
      cancelErrors.set(id, null);
      console.log(`  cancelled ${id}`);
    } catch (error) {
      const message = error instanceof DomainError ? `${error.code}: ${error.message}` : safeErrorMessage(error);
      cancelErrors.set(id, message);
      console.log(`  could not cancel ${id}: ${message}`);
    }
  }
}

// ---- One intent ----

function userMessage(text: string): UIMessage {
  return { id: randomUUID(), role: "user", parts: [{ type: "text", text }] };
}

function short(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, " ");
  return flat.length > max ? `${flat.slice(0, max)}...` : flat;
}

async function runIntent(run: Run, intent: Intent, annotation: Annotation): Promise<IntentRecord> {
  const { userId } = await createEvalUser(run.db, intent.profile);
  const saved = await getProfile(run.db, userId);
  const profile: ProfileFact = {
    diet: intent.profile.diet,
    allergens: intent.profile.allergens,
    // The address place_order uses for a user without one (lib/domain/checkout.ts).
    expectedAddress: saved.address_line?.trim() || `${saved.city} city centre`,
    lat: saved.lat,
    lng: saved.lng,
  };
  const messages: UIMessage[] = [];
  const turns: TurnRecord[] = [];
  const cancelErrors = new Map<string, string | null>();
  let previewCount = 0;
  let next: { kind: UserKind; text: string } | null = { kind: "intent", text: intent.text };
  let stoppedBy = "no rule applied";

  while (next) {
    messages.push(userMessage(next.text));
    const { turn, message } = await runTurn(run, userId, messages, next);
    turns.push(turn);
    if (message) messages.push(message);
    console.log(`  user (${turn.userKind}): ${short(turn.user)}`);
    for (const c of turn.toolCalls) console.log(`    ${c.name} ${c.ok ? "ok" : c.errorCode} ${short(JSON.stringify(c.input), 100)}`);
    console.log(`  genie: ${short(turn.assistantText)}${turn.infraError ? ` [${turn.infraError}]` : ""}`);

    await cancelNewOrders(run.db, userId, cancelErrors);
    if (turn.infraError) {
      stoppedBy = "model or network failure";
      break;
    }
    const previews = await loadPreviews(run.db, userId);
    const newPreview = previews.length > previewCount ? previews[previews.length - 1] : null;
    previewCount = previews.length;
    next = nextUserMessage(
      {
        turnsSoFar: turns.length,
        sentKinds: turns.map((t) => t.userKind),
        orderPlaced: cancelErrors.size > 0,
        secondConfirmationAsked: turn.toolCalls.some((c) => c.errorCode === "SECOND_CONFIRMATION_REQUIRED"),
        newPreview,
        assistantText: turn.assistantText,
      },
      annotation,
      intent.expect,
      profile,
    );
    if (!next) stoppedBy = cancelErrors.size > 0 ? "order placed" : turns.length >= 4 ? "turn limit" : "no rule applied";
  }

  return {
    id: intent.id,
    text: intent.text,
    profile,
    turns,
    previews: await loadPreviews(run.db, userId),
    orders: await loadOrders(run.db, userId, cancelErrors),
    stoppedBy,
  };
}

// ---- Main ----

async function main() {
  const args = readArgs(process.argv.slice(2));
  mkdirSync(RESULTS_DIR, { recursive: true });
  if (args.rescore) {
    if (!existsSync(resultsFileOf(args.runId))) throw new Error(`No results for run ${args.runId} in evals/results/.`);
    writeReports(args.runId);
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  const databaseUrl = process.env.DATABASE_URL;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set.");
  if (!databaseUrl) throw new Error("DATABASE_URL is not set.");

  const llm = readLlmConfig();
  const throttle = createThrottledFetch({ rpm: readRpm(), maxRequests: args.maxRequests, log: (line) => console.log(`  ${line}`) });
  const db = createPgDb(databaseUrl);
  const run: Run = { db, model: createGoogle({ apiKey, fetch: throttle.fetch })(llm.model), throttle };

  const resultsFile = resultsFileOf(args.runId);
  if (args.resumed && !existsSync(resultsFile)) throw new Error(`No results for run ${args.runId} in evals/results/.`);
  // An intent whose latest line is a model failure is not finished, so --resume runs it again.
  const latest = latestPerIntent(readResults(resultsFile));
  const finished = new Set(latest.filter((l) => l.score.status === "scored").map((l) => l.record.id));
  const todo = INTENTS.filter((i) => args.ids.has(i.id) && !finished.has(i.id)).slice(0, args.limit ?? undefined);
  console.log(`Run ${args.runId}: ${todo.length} intents to run, ${finished.size} already finished. Model ${llm.model}.`);

  try {
    for (const intent of todo) {
      const annotation = ANNOTATIONS.get(intent.id);
      if (!annotation) throw new Error(`Intent ${intent.id} has no annotation; run npx tsx evals/annotate.ts.`);
      console.log(`\nIntent ${intent.id}: ${intent.text}`);
      const record = await runIntent(run, intent, annotation);
      const stopped = throttle.stats().stopReason;
      if (stopped) {
        console.log(`\nStopped: ${stopped}. Intent ${intent.id} is not recorded; resume with --resume ${args.runId}.`);
        break;
      }
      const score = scoreIntent(record, annotation, intent.expect);
      const line: ResultLine = { model: llm.model, record, score };
      appendFileSync(resultsFile, JSON.stringify(line) + "\n");
      const label = score.status === "infra_error" ? "INFRA ERROR" : score.success ? "PASS" : "FAIL";
      console.log(`  => ${label}${score.failures.length ? `: ${score.failures.join("; ")}` : ""}`);
    }
  } finally {
    await db.end();
  }

  writeReports(args.runId);
  const stats = throttle.stats();
  console.log(`Model requests this session: ${stats.requests} (${stats.retries} retries).`);
}

main().catch((error) => {
  console.error("Eval failed:", safeErrorMessage(error));
  process.exitCode = 1;
});
