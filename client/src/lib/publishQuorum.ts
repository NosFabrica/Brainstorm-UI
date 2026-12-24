/** One relay's answer to a publish. */
export interface PublishOutcome {
  ok: boolean;
  from: string;
  message?: string;
}

/** The message of a relay that said nothing in time: it may take the event yet. */
export const TIMED_OUT = "timed out";

const STANDING_REFUSAL = /(^|[\s:])(blocked|restricted|auth-required):/i;

/**
 * Whether a relay's answer says it does not take this event from this author, however often
 * it is sent: a kind it doesn't keep, members only, a login this app doesn't make (NIP-01's
 * `blocked:`, `restricted:` and `auth-required:`, wherever the relay put the prefix). Silence,
 * a timeout, `rate-limited:` and `error:` are not: the relay may take it next time.
 */
export function refusesForGood(outcome: PublishOutcome): boolean {
  return !outcome.ok && STANDING_REFUSAL.test(outcome.message ?? "");
}

/**
 * Publish to many relays and answer as soon as `need` of them have accepted —
 * or every relay has answered, or `timeoutMs` has passed for the silent ones —
 * so one slow relay can't hold the user's button for the relay library's full
 * 30 seconds. The sends that haven't answered keep going in the background;
 * they just no longer hold anyone up.
 *
 * `need` may be a function of how many relays have refused for good so far
 * (`refusesForGood`), for a caller whose count leaves those out.
 */
export function publishUntilEnough(
  relays: string[],
  send: (relay: string) => Promise<PublishOutcome>,
  { need, timeoutMs }: { need: number | ((refusing: number) => number); timeoutMs: number },
): Promise<{ accepted: string[]; failed: PublishOutcome[]; total: number }> {
  const total = relays.length;
  let refusing = 0;
  // A fixed need is at least one; a caller's own count may already be met (nothing more needed).
  const enough = () =>
    typeof need === "number" ? Math.max(1, Math.min(need, total)) : Math.min(need(refusing), total);
  const accepted: string[] = [];
  const failed: PublishOutcome[] = [];
  if (total === 0) return Promise.resolve({ accepted, failed, total });

  return new Promise((resolve) => {
    let settled = 0;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve({ accepted: [...accepted], failed: [...failed], total });
    };
    for (const relay of relays) {
      let answered = false;
      const cap = setTimeout(() => {
        if (answered) return;
        answered = true;
        failed.push({ ok: false, from: relay, message: TIMED_OUT });
        if (++settled === total) finish();
      }, timeoutMs);
      void send(relay)
        .catch((e): PublishOutcome => ({ ok: false, from: relay, message: e instanceof Error ? e.message : String(e) }))
        .then((out) => {
          if (answered) return;
          answered = true;
          clearTimeout(cap);
          if (out.ok) accepted.push(relay);
          else {
            failed.push({ ...out, from: relay });
            if (refusesForGood(out)) refusing++;
          }
          if (++settled === total || accepted.length >= enough()) finish();
        });
    }
  });
}
