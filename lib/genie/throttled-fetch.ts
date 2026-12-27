// A fetch for the eval script only (docs/plan.md section 2.11), passed to
// createGoogle({ fetch }). The live chat does not use it.
//
// - Spacing: requests start at least 60000 / rpm ms apart, so a run stays under the
//   free tier's per-minute limit.
// - 429 or 503: waits for the delay the server states (Retry-After, or "retryDelay"
//   in Gemini's error body), or longer with exponential backoff, then tries again,
//   up to maxRetries times. After that the error response goes back to the AI SDK.
// - Stops: a daily-quota 429, or reaching maxRequests, sets stopReason and throws
//   EvalStop. Every later call throws too, so the runner can end the run cleanly.

export class EvalStop extends Error {}

export type ThrottleOptions = {
  rpm: number;
  /** Requests allowed in this run, retries included. No limit if left out. */
  maxRequests?: number;
  maxRetries?: number;
  /** For tests: a fake fetch and a fake clock. */
  baseFetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (line: string) => void;
};

export type ThrottleStats = { requests: number; retries: number; waitedMs: number; stopReason: string | null };

export type ThrottledFetch = { fetch: typeof fetch; stats: () => ThrottleStats };

const DEFAULT_MAX_RETRIES = 5;
const FIRST_BACKOFF_MS = 2000;

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Gemini names the quota it ran out of; a per-day one will not reset during the run. */
export function isDailyQuotaError(body: string): boolean {
  return /PerDay/i.test(body);
}

/** The wait the server asked for, in ms, or null if it gave none. */
export function statedRetryDelayMs(headers: Headers, body: string): number | null {
  const header = headers.get("retry-after");
  if (header !== null) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
    const date = Date.parse(header);
    if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  }
  const match = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(body);
  return match ? Number(match[1]) * 1000 : null;
}

export function createThrottledFetch(options: ThrottleOptions): ThrottledFetch {
  const gapMs = 60000 / options.rpm;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const baseFetch = options.baseFetch ?? fetch;
  const sleep = options.sleep ?? realSleep;
  const now = options.now ?? Date.now;
  const log = options.log ?? (() => {});

  let nextStart = 0;
  let requests = 0;
  let retries = 0;
  let waitedMs = 0;
  let stopReason: string | null = null;

  function stop(reason: string): never {
    stopReason = reason;
    throw new EvalStop(reason);
  }

  /** How long to wait before the next request. The slot is taken before any await. */
  function takeSlot(): number {
    const start = Math.max(now(), nextStart);
    nextStart = start + gapMs;
    return start - now();
  }

  const throttled: typeof fetch = async (input, init) => {
    for (let attempt = 0; ; attempt++) {
      if (stopReason) throw new EvalStop(stopReason);
      if (options.maxRequests !== undefined && requests >= options.maxRequests) {
        stop(`the limit of ${options.maxRequests} model requests for this run was reached`);
      }
      const wait = takeSlot();
      if (wait > 0) {
        waitedMs += wait;
        await sleep(wait);
      }
      requests++;

      const response = await baseFetch(input, init);
      if (response.status !== 429 && response.status !== 503) return response;

      const body = await response.clone().text();
      if (response.status === 429 && isDailyQuotaError(body)) stop("the model's daily quota is used up");
      if (attempt >= maxRetries) return response;

      const delay = Math.max(statedRetryDelayMs(response.headers, body) ?? 0, FIRST_BACKOFF_MS * 2 ** attempt);
      retries++;
      log(`Model service answered ${response.status}; waiting ${Math.ceil(delay / 1000)} s (retry ${attempt + 1} of ${maxRetries}).`);
      nextStart = Math.max(nextStart, now() + delay);
    }
  };

  return { fetch: throttled, stats: () => ({ requests, retries, waitedMs, stopReason }) };
}
