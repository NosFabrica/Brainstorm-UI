/** One relay's answer to a publish. */
export interface PublishOutcome {
  ok: boolean;
  from: string;
  message?: string;
}

/** The message of a relay that said nothing in time: it may take the event yet. */
export const TIMED_OUT = "timed out";

/** How long the relay library itself waits for a relay (applesauce-relay's `publishTimeout`). */
export const LAST_WAIT_MS = 30_000;

/** Whether an answer is the relay library's own "it said nothing in time", not the relay's word. */
export const saidNothing = (outcome: PublishOutcome) => !outcome.ok && /^time(d )?out\b/i.test(outcome.message ?? "");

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

/** Which relays have taken an event so far, and what the others said. */
export interface PublishProgress {
  accepted: readonly string[];
  failed: readonly PublishOutcome[];
}

/**
 * Publish to many relays and answer as soon as `need` of them have accepted —
 * or every relay has answered, or `timeoutMs` has passed for the silent ones —
 * so one slow relay can't hold the user's button for the relay library's full
 * 30 seconds. The sends that haven't answered keep going in the background;
 * they just no longer hold anyone up.
 *
 * `need` may be a function of how many relays have refused for good so far
 * (`refusesForGood`), for a caller whose count leaves those out, and of who has
 * answered what, for one who minds which relays took it.
 *
 * With `giveUpMs`, `timeoutMs` ends the wait only once a relay has accepted. Until one
 * has, a relay still silent may yet: calling that a failure makes the person send it
 * twice. So it waits for the first to accept, for them all to answer, or for `giveUpMs`.
 */
export function publishUntilEnough(
  relays: string[],
  send: (relay: string) => Promise<PublishOutcome>,
  {
    need,
    timeoutMs,
    giveUpMs = timeoutMs,
  }: {
    need: number | ((refusing: number, progress: PublishProgress) => number);
    timeoutMs: number;
    giveUpMs?: number;
  },
): Promise<{ accepted: string[]; failed: PublishOutcome[]; total: number }> {
  const total = relays.length;
  let refusing = 0;
  const accepted: string[] = [];
  const failed: PublishOutcome[] = [];
  // A fixed need is at least one; a caller's own count may already be met (nothing more needed).
  const enough = () =>
    typeof need === "number"
      ? Math.max(1, Math.min(need, total))
      : Math.min(need(refusing, { accepted, failed }), total);
  if (total === 0) return Promise.resolve({ accepted, failed, total });

  return new Promise((resolve) => {
    const silent = new Set(relays);
    let settled = 0;
    let done = false;
    let late = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(cap);
      clearTimeout(end);
      // Before the cap, one that hasn't answered hasn't failed: it is only not waited for.
      const timedOut = [...(late ? silent : [])].map((from) => ({ ok: false, from, message: TIMED_OUT }));
      resolve({ accepted: [...accepted], failed: [...failed, ...timedOut], total });
    };
    const cap = setTimeout(() => {
      late = true;
      if (accepted.length) finish();
    }, timeoutMs);
    const end = setTimeout(finish, Math.max(giveUpMs, timeoutMs));
    for (const relay of relays) {
      void send(relay)
        .catch((e): PublishOutcome => ({ ok: false, from: relay, message: e instanceof Error ? e.message : String(e) }))
        .then((out) => {
          if (done) return;
          silent.delete(relay);
          if (out.ok) accepted.push(relay);
          else {
            failed.push({ ...out, from: relay });
            if (refusesForGood(out)) refusing++;
          }
          if (++settled === total || accepted.length >= enough() || (late && accepted.length)) finish();
        });
    }
  });
}
