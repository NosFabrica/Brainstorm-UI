/**
 * Canned replies for the support admin — the answers that repeat, saved per
 * device (the same localStorage idiom as everything else in support; shared
 * team snippets can move server-side if the team ever wants them). Insert
 * into the reply box, edit before sending — a starting point, not a bot.
 */

export interface CannedReply {
  id: string;
  title: string;
  body: string;
  createdAt: string;
}

const KEY = "brainstorm_support_canned";
const TITLE_MAX = 32;

/**
 * The common support moves, pre-written so a new device never starts from a
 * blank dropdown: acknowledge, ask for detail, status update, fix shipped,
 * feedback thanks. Seeded ONCE (key absent) as ordinary replies — edit before
 * sending, delete in Manage; deleted starters never come back. Stored
 * oldest-first so the newest-first listing leads with Acknowledge.
 */
const STARTERS: ReadonlyArray<[title: string, body: string]> = [
  ["Thanks for the feedback", "Thanks for the feedback. We've shared it with the team. Keep it coming."],
  [
    "Fix shipped, please confirm",
    "This should be fixed now. Could you give it another try and reply here if anything still looks off?",
  ],
  [
    "Status update",
    "We've reproduced what you reported and we're working on a fix. We'll message you here when it's out.",
  ],
  [
    "Need more info",
    "Thanks for flagging this. Which page were you on, what did you do, and what did you expect to happen? That'll help us reproduce it.",
  ],
  [
    "Acknowledge the ticket",
    "Thanks for getting in touch. Your ticket is with the team now. We'll reply here as soon as we know more.",
  ],
];

function seed(): CannedReply[] {
  const now = new Date().toISOString();
  return STARTERS.map(([title, body], i) => ({
    id: `cnd_starter_${i}`,
    title,
    body,
    createdAt: now,
  }));
}

function read(): CannedReply[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) {
      const starters = seed();
      write(starters);
      return starters;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function write(replies: CannedReply[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(replies));
  } catch {
    /* storage failures cost a snippet, never a crash */
  }
}

export function listCanned(): CannedReply[] {
  // Insertion order reversed — deterministic newest-first even when two
  // saves land in the same millisecond.
  return read().slice().reverse();
}

export function saveCanned(title: string, body: string): CannedReply {
  const trimmedTitle = title.trim();
  const reply: CannedReply = {
    id: `cnd_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    title: trimmedTitle || `${body.trim().slice(0, TITLE_MAX - 1)}…`,
    body,
    createdAt: new Date().toISOString(),
  };
  write([...read(), reply]);
  return reply;
}

/** Refine a snippet in place — same id, title and position, new wording. */
export function updateCanned(id: string, body: string): void {
  write(read().map((c) => (c.id === id ? { ...c, body } : c)));
}

export function removeCanned(id: string): void {
  write(read().filter((c) => c.id !== id));
}
