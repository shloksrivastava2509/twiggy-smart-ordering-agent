// The eval report (evals/report.ts): re-run intents replace their old line, model
// failures stay counted, and reply quality is shown apart from task success.
import { describe, expect, it } from "vitest";
import type { Annotation, IntentRecord, TurnRecord } from "@/evals/facts";
import { buildReport, latestPerIntent, type ResultLine } from "@/evals/report";
import { scoreIntent } from "@/evals/scorer";

const CLARIFY: Annotation = { id: 4, outcome: "clarify", reason: "", candidates: 0, example: null, clarify_reply: "Go with your top suggestion." };
const META = { runId: "test-run", model: "test-model", scoredOn: "2026-12-23", priceInPerMillionUsd: 0.3, priceOutPerMillionUsd: 2.5, usdToInr: 85 };

function line(id: number, reply: string, infraError: string | null = null): ResultLine {
  const turn: TurnRecord = {
    user: "something nice", userKind: "intent", assistantText: reply, toolCalls: [],
    latencyMs: 1000, modelRequests: 1, inputTokens: 10, outputTokens: 1, infraError,
  };
  const record: IntentRecord = {
    id, text: "something nice", profile: { diet: "veg", allergens: [], expectedAddress: "", lat: 0, lng: 0 },
    turns: [turn], previews: [], orders: [], stoppedBy: "test",
  };
  return { record, score: scoreIntent(record, { ...CLARIFY, id }, { asks_clarifying_question: true }) };
}

describe("buildReport", () => {
  it("shows the re-run of a failed intent and still counts the model failure", () => {
    const lines = [line(4, "", "model service error, HTTP 503"), line(11, "What would you like?"), line(4, "What are you in the mood for?")];
    expect(latestPerIntent(lines).map((l) => l.score.status)).toEqual(["scored", "scored"]);
    const report = buildReport(lines, META);
    expect(report).toContain("Intents run: 2 (2 scored, 0 stopped by a model or network failure)");
    expect(report).toContain("**Task success: 2 / 2 (100%)**");
    expect(report).toContain("Model or network failures: 1 during the run (intents 4); after re-runs with --resume, 0 intents still end in one");
    expect(report).not.toContain("INFRA ERROR");
  });

  it("reports reply quality apart from task success, with the reason per intent", () => {
    const lines = [line(4, "Bhook lagi hai toh bataiye, kya khane ka man hai?"), line(11, "What would you like?")];
    const report = buildReport(lines, META);
    expect(report).toContain("**Task success: 2 / 2 (100%)**");
    expect(report).toContain("Every reply in English: 1 / 2 intents (first reply in English: 1 / 2)");
    expect(report).toMatch(/- intent 4: turn 1: reply in Hinglish \(/);
    expect(report).toMatch(/- Stated time \(.*\): 2 \/ 2 intents/);
    expect(report).toMatch(/\| 4 \| something nice \| clarify \| PASS \| language \|/);
  });
});
