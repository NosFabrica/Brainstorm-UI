/**
 * The relays capability: working with relays as a client does (./tools): reading a NIP, asking
 * relays for events and sending them events signed by throwaway test keys, to check how they
 * behave. A check runs long, so a turn that has started on one gets the steps it takes, and its
 * last step is the model's to report on, not a stop mid-way.
 *
 * Few conversations check relays, and the relay tools and their instructions are long, so until
 * one does, one short tool stands for them (`work_with_relays`). Called, it offers them from the
 * next step on, and in every later turn of the conversation. A model that calls one of them
 * directly is answered all the same.
 *
 * Reading a NIP is offered beside it where events can be read and proposed (lib/assistant/events):
 * what a kind holds is looked up there, and doing so starts no check.
 */
import type { AgentMessage, CapabilityModule, ToolSpec } from "@/lib/assistant/types";
import { READ_NIP, RELAY_TOOLS, relayOutputShort, relayTools, runRelayTool } from "./tools";

export const WORK_WITH_RELAYS = "work_with_relays";

/** The model calls a check of relays may take, once a turn has started on one: reading the NIPs, then a case or two a call. */
const RELAY_STEPS = 14;
const LAST_STEP =
  "This is your last step this turn: call no more tools. Report what you have found so far, and what is still to check, which they can ask you to carry on with.";
const RELAYS_STOPPED =
  "I ran out of steps before I could finish. The relay checks I ran are listed above: ask me to carry on and I'll pick up from there.";

function gateTool(readsElsewhere: boolean): ToolSpec {
  return {
    name: WORK_WITH_RELAYS,
    description: `Work with Nostr relays directly, as a client does: read the NIPs, read a relay's NIP-11 document, make test keys, ask relays for events and send them events, to check how relays behave (the person's DM inbox relays, their relay list, a relay they name). Call this first: the relay tools are offered from your next step on.${readsElsewhere ? " Not needed to read events or a NIP." : ""}`,
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  };
}

/** Whether the conversation has worked with relays already: then their tools are offered from the start. */
const workedWithRelays = (history: AgentMessage[], opens: (name: string) => boolean) =>
  history.some((m) => m.role === "tool" && opens(m.name));

export const relays: CapabilityModule = {
  id: "relays",
  short: Object.fromEntries(RELAY_TOOLS.map((name) => [name, (output: unknown) => relayOutputShort(name, output)])),
  open: (deps, turn) => {
    const bench = deps.relays;
    if (!bench) return null;
    // Where NIPs are read for events too, reading one is no start on a check of relays.
    const nips = !!deps.events;
    const opens = (name: string) =>
      name === WORK_WITH_RELAYS || (RELAY_TOOLS.includes(name) && !(nips && name === READ_NIP));
    let opened = workedWithRelays(turn.history, opens);
    const all = relayTools();
    const atFirst = [gateTool(nips), ...(nips ? all.filter((t) => t.name === READ_NIP) : [])];
    return {
      id: "relays",
      get tools() {
        return opened ? all : atFirst;
      },
      accepts: [WORK_WITH_RELAYS, ...RELAY_TOOLS],
      rules: [],
      // Said last: it is the person's own, and what comes before it is the same for everyone.
      get context() {
        return opened && !deps.events ? [`The person's pubkey is ${bench.me}: "me" to the relay tools.`] : [];
      },
      long: { steps: RELAY_STEPS, lastStep: LAST_STEP, stopped: RELAYS_STOPPED },
      // In the order asked: a case that reads what the call before it sent finds it sent.
      queue: () => "relays",
      run: async (call) => {
        if (opens(call.name)) opened = true;
        if (call.name === WORK_WITH_RELAYS)
          return {
            status: "ready",
            tools: RELAY_TOOLS,
            message:
              "The relay tools are offered from your next step, with how to use them. Read the NIPs a check turns on first.",
          };
        const nip = (call.input as { nip?: unknown } | null)?.nip;
        turn.doing(call.name === READ_NIP ? { at: "nip", nip: String(nip ?? "") } : { at: "relays" });
        return runRelayTool(call.name, call.input, bench);
      },
    };
  },
};
