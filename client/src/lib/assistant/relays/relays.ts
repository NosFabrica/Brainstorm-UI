/**
 * The relays capability: working with relays as a client does (./tools): reading a NIP, asking
 * relays for events and sending them events signed by throwaway test keys, to check how they
 * behave. A check runs long, so a turn that has started on one gets the steps it takes, and its
 * last step is the model's to report on, not a stop mid-way.
 */
import type { CapabilityModule } from "@/lib/assistant/types";
import { READ_NIP, RELAY_TOOLS, relayOutputShort, relayTools, runRelayTool } from "./tools";

/** The model calls a check of relays may take, once a turn has started on one: reading the NIPs, then a case or two a call. */
const RELAY_STEPS = 14;
const LAST_STEP =
  "This is your last step this turn: call no more tools. Report what you have found so far, and what is still to check, which they can ask you to carry on with.";
const RELAYS_STOPPED =
  "I ran out of steps before I could finish. The relay checks I ran are listed above: ask me to carry on and I'll pick up from there.";

export const relays: CapabilityModule = {
  id: "relays",
  short: Object.fromEntries(RELAY_TOOLS.map((name) => [name, (output: unknown) => relayOutputShort(name, output)])),
  open: (deps, turn) => {
    const bench = deps.relays;
    if (!bench) return null;
    return {
      id: "relays",
      tools: relayTools(),
      rules: [],
      // Said last: it is the person's own, and what comes before it is the same for everyone.
      context: [`The person's pubkey is ${bench.me}: "me" to the relay tools.`],
      long: { steps: RELAY_STEPS, lastStep: LAST_STEP, stopped: RELAYS_STOPPED },
      // In the order asked: a case that reads what the call before it sent finds it sent.
      queue: () => "relays",
      run: async (call) => {
        const nip = (call.input as { nip?: unknown } | null)?.nip;
        turn.doing(call.name === READ_NIP ? { at: "nip", nip: String(nip ?? "") } : { at: "relays" });
        return runRelayTool(call.name, call.input, bench);
      },
    };
  },
};
