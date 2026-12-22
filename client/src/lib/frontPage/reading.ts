/**
 * The paper as it is read: which way the reader is going, how far they are, and the room it
 * keeps for the bars that lie over it.
 *
 * The paper scrolls inside its own frame, so the page is told nothing of it. The frame allows
 * the page to look (`allow-same-origin`) and still runs nothing (no `allow-scripts`). It has to
 * be looked at: with scripts off, Safari sends no scroll event out of a frame.
 */

/** How far the paper must move one way before that is a direction, and not a jitter. */
const SLACK = 8;
/** Near the top nothing has been read yet to make room for. */
const TOP = 80;
/** Within this of the end the paper is read, and what comes next is in the bars. */
const END = 24;
/** Looked at each frame while it moves, and this often (ms) once it has rested. */
const REST = 100;
const RESTS_AFTER = 400;

/** The room the page's bars take over the paper, in px. */
export interface PaperRoom {
  /** All they take at the top and at the foot, while they show: what the paper keeps clear at its two ends. */
  top: number;
  bottom: number;
  /** What of it they take right now: where the paper's own section links stand, and its foot. */
  bars: number;
  foot: number;
}

/**
 * The paper's side of it, in the frame's own document. The values here are the bars as they
 * usually are, so a paper is drawn in its place before the page has measured them.
 * `scroll-padding` is for every way there is to a place on the page: a section's link, Find,
 * the Tab key.
 */
export const ROOM_CSS = `html {
  --bs-edge: 8px;
  padding-top: calc(var(--bs-room-top, 105px) + var(--bs-edge));
  padding-bottom: calc(var(--bs-room-bottom, 0px) + var(--bs-edge));
  scroll-padding-top: var(--bs-room-top, 105px);
  scroll-padding-bottom: var(--bs-room-bottom, 0px);
}
@media (min-width: 600px) { html { --bs-edge: 16px; } }
@media (max-height: 560px) { html { --bs-edge: 0px; } }
@media (max-width: 720px) {
  /* Whole to its edges: faded out at the right, it let the story under it show through. The
     fade that says there is more to the right is laid over it instead. */
  .bs-sections { top: var(--bs-bars, 105px); -webkit-mask-image: none; mask-image: none; transition: top 200ms ease-out; }
  .bs-sections::after {
    content: "";
    position: sticky;
    right: 0;
    flex: none;
    width: 44px;
    margin-left: -44px;
    background: linear-gradient(90deg, transparent, var(--paper));
    pointer-events: none;
  }
}
.bs-sheet:popover-open { bottom: var(--bs-foot, 0px); }
@media (prefers-reduced-motion: reduce) { .bs-sections { transition: none; } }`;

export interface Following {
  /** Gives the paper its room as it now is, without waiting for the next look. */
  settle: () => void;
  stop: () => void;
}

export function followPaper(
  frame: HTMLIFrameElement,
  {
    room,
    onTurn,
    onRead,
  }: {
    room: () => PaperRoom;
    /** Reading on (true), or not: turned back, at either end, or gone to a section. */
    onTurn: (down: boolean) => void;
    /** How much of the paper is above the foot of the screen, 0 to 1. */
    onRead: (part: number) => void;
  },
): Following {
  let root: HTMLElement | null = null;
  let given = "";
  let last = 0;
  let seen = -1;
  let movedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let raf = 0;

  const settle = () => {
    const now = frame.contentDocument?.documentElement ?? null;
    const { top, bottom, bars, foot } = room();
    const next = [top, bottom, bars, foot].join();
    // The frame's document is another once the paper is in it, and has been given nothing.
    if (!now || (now === root && next === given)) return;
    root = now;
    given = next;
    now.style.setProperty("--bs-room-top", `${top}px`);
    now.style.setProperty("--bs-room-bottom", `${bottom}px`);
    now.style.setProperty("--bs-bars", `${bars}px`);
    now.style.setProperty("--bs-foot", `${foot}px`);
  };

  const look = () => {
    const before = root;
    settle();
    const view = frame.contentWindow;
    if (view && root) {
      if (root !== before) {
        last = 0;
        seen = -1;
      }
      const most = Math.max(0, root.scrollHeight - view.innerHeight);
      // Safari's bounce goes past both ends.
      const y = Math.min(most, Math.max(0, view.scrollY));
      if (y !== seen) {
        const jumped = seen >= 0 && Math.abs(y - seen) > view.innerHeight;
        seen = y;
        movedAt = Date.now();
        onRead(most > 0 ? y / most : 0);
        const down = y - last > SLACK;
        const up = last - y > SLACK;
        if (y < TOP || y > most - END || jumped) onTurn(false);
        else if (down || up) onTurn(down);
        if (y < TOP || y > most - END || jumped || down || up) last = y;
      }
    }
    if (Date.now() - movedAt < RESTS_AFTER) raf = requestAnimationFrame(look);
    else timer = setTimeout(look, REST);
  };
  look();

  return {
    settle,
    stop: () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    },
  };
}
