// How many messages one user may send to Genie. Signup is open and everyone shares
// the model's daily quota, so one account must not use it all up.

import { CHAT_MESSAGES_PER_DAY, CHAT_MESSAGES_PER_MINUTE } from "@/lib/config";
import type { Queryable } from "@/lib/db/client";
import { safeErrorMessage } from "@/lib/db/safe-error";
import { DomainError } from "./errors";

type Usage = { minute_count: number; minute_left: number; day_count: number; day_left: number };

/**
 * Adds one message to the user's two counters and returns them, with the seconds until
 * each starts again. A counter starts again at the first message after its minute or
 * day is over. One statement, so two messages at the same moment are both counted.
 */
async function countMessage(q: Queryable, userId: string): Promise<Usage> {
  const [usage] = await q.query<Usage>(
    `INSERT INTO chat_usage AS u (user_id) VALUES ($1)
     ON CONFLICT (user_id) DO UPDATE SET
       minute_count = CASE WHEN u.minute_start > now() - interval '1 minute' THEN u.minute_count + 1 ELSE 1 END,
       minute_start = CASE WHEN u.minute_start > now() - interval '1 minute' THEN u.minute_start ELSE now() END,
       day_count    = CASE WHEN u.day_start > now() - interval '1 day' THEN u.day_count + 1 ELSE 1 END,
       day_start    = CASE WHEN u.day_start > now() - interval '1 day' THEN u.day_start ELSE now() END
     RETURNING minute_count, ceil(extract(epoch FROM minute_start + interval '1 minute' - now()))::int AS minute_left,
               day_count, ceil(extract(epoch FROM day_start + interval '1 day' - now()))::int AS day_left`,
    [userId],
  );
  return usage;
}

function tooMany(message: string, nextStep: string, retryAfterSeconds: number): DomainError {
  return new DomainError("RATE_LIMITED", message, nextStep, { retry_after_seconds: retryAfterSeconds });
}

/** Counts this message; throws RATE_LIMITED if the user is over a limit. If counting itself fails, the message goes through. */
export async function checkChatLimit(q: Queryable, userId: string): Promise<void> {
  let usage: Usage;
  try {
    usage = await countMessage(q, userId);
  } catch (err) {
    console.error("Could not count a chat message:", safeErrorMessage(err));
    return;
  }
  if (usage.day_count > CHAT_MESSAGES_PER_DAY) {
    throw tooMany(`You have reached today's limit of ${CHAT_MESSAGES_PER_DAY} messages to Genie.`, "Please come back tomorrow.", usage.day_left);
  }
  if (usage.minute_count > CHAT_MESSAGES_PER_MINUTE) {
    throw tooMany("That was a lot of messages at once. Please give Genie a minute.", "Wait a minute, then send it again.", usage.minute_left);
  }
}
