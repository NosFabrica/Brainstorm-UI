/**
 * Runs a program where it can do no harm (docs/adr/0016): in a worker, inside a frame of
 * public/screen-frame.html with an origin of its own and a policy that lets nothing out. What it
 * says comes back over one message channel; the one thing it can ask is a call by name, which
 * `answer` runs or refuses. The frame, and the worker with it, is gone once the run ends.
 */
import { ProgramFailed } from "@/lib/assistant/screens/screens";
import { CONTROLS_MOST, controlsOf } from "@/lib/assistant/screens/view";

export const FRAME_PATH = "/screen-frame.html";
/** How long a program may work without waiting on a read, before it is taken for stuck; and a run in all. */
export const STUCK_MS = 15_000;
export const RUN_MS = 120_000;
/** How long the frame may take to load: a page of a few lines, from our own server. */
const LOAD_MS = 20_000;
const LOGS_MOST = 50;
const LOG_MOST = 500;

export interface FrameDone {
  blocks: unknown;
  controls: unknown;
  logs: string[];
}

/** What the frame passed on: text, of an object. Null for anything else. */
function saidIn(data: unknown): Record<string, unknown> | null {
  if (typeof data !== "string") return null;
  try {
    const said: unknown = JSON.parse(data);
    return said && typeof said === "object" ? (said as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function runInFrame(
  source: string,
  {
    answer,
    lineIn,
    signal,
  }: {
    answer: (name: string, args: unknown[]) => Promise<unknown>;
    /** The program's own line, of a line of the source. */
    lineIn: (at: unknown) => number | undefined;
    signal?: AbortSignal;
  },
): Promise<FrameDone> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    const { port1: port, port2: theirs } = new MessageChannel();
    const logs: string[] = [];
    const controls: unknown[] = [];
    let out = 0;
    let over = false;
    let idle: ReturnType<typeof setTimeout> | undefined;

    const end = (settle: () => void) => {
      if (over) return;
      over = true;
      clearTimeout(idle);
      clearTimeout(whole);
      window.removeEventListener("message", ready);
      signal?.removeEventListener("abort", stopped);
      port.close();
      frame.remove();
      settle();
    };
    const fail = (message: string, line?: number) =>
      end(() => reject(new ProgramFailed(message, line, logs, controlsOf(controls))));
    const stopped = () => fail("It was stopped.");
    const whole = setTimeout(() => fail("It took longer than two minutes. Read less, or in fewer calls."), RUN_MS);
    /** The clock runs while the program itself works, not while it waits on a read. */
    const watch = () => {
      clearTimeout(idle);
      if (!out && !over)
        idle = setTimeout(
          () =>
            fail("It worked for 15 seconds without finishing: a loop that never ends, or far too much to go through."),
          STUCK_MS,
        );
    };

    port.onmessage = ({ data }: MessageEvent) => {
      const said = over ? null : saidIn(data);
      if (!said) return;
      const { type, id, name, args, text, message, at, blocks, control } = said;
      if (type === "call") {
        out++;
        clearTimeout(idle);
        // Whatever comes of it, the program hears: one never answered would wait for ever.
        void Promise.resolve()
          .then(() => answer(String(name), Array.isArray(args) ? args : []))
          .then(
            (value) => ({ id, value }),
            (e: unknown) => ({ id, error: e instanceof Error ? e.message : String(e) }),
          )
          .then((reply) => {
            out--;
            if (over) return;
            port.postMessage(reply);
            watch();
          });
      } else if (type === "log") {
        if (logs.length < LOGS_MOST) logs.push(String(text).slice(0, LOG_MOST));
      } else if (type === "control") {
        if (controls.length < CONTROLS_MOST) controls.push(control);
      } else if (type === "failed") fail(String(message).slice(0, LOG_MOST), lineIn(at));
      else if (type === "done") end(() => resolve({ blocks, controls, logs }));
    };

    const ready = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow || e.data !== "screen-frame-ready") return;
      window.removeEventListener("message", ready);
      // Its origin is opaque, so there is none to name: it is the frame just checked that is spoken to.
      frame.contentWindow!.postMessage(source, "*", [theirs]);
      watch();
    };

    if (signal?.aborted) return stopped();
    signal?.addEventListener("abort", stopped, { once: true });
    window.addEventListener("message", ready);
    idle = setTimeout(() => end(() => reject(new Error("the place it runs in didn't load"))), LOAD_MS);
    // Never with allow-same-origin: that would hand the program this page's session and keys.
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.title = "Where the screen's program runs";
    frame.tabIndex = -1;
    frame.hidden = true;
    frame.src = FRAME_PATH;
    document.body.appendChild(frame);
  });
}
