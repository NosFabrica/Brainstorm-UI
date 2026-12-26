/**
 * What became of asking a person's own relays and file servers, and of sending to them, judged a row
 * each (lib/accountHealth). Pure: the asking is services/assistant/healthRelays and healthFiles.
 *
 * A refusal is `fix`, in the relay's own words. So is one that couldn't be reached twice. What nobody
 * could tell (a sign-in the person declined, nothing to test with) is `unknown`.
 */
import type { NostrEvent } from "nostr-tools";
import type { HealthCheck, HealthLevel } from "@/lib/accountHealth";
import { beats } from "@/lib/relayRequest";

/** How a relay took a question. */
export type Answer =
  | { is: "answered" }
  | { is: "auth" }
  | { is: "refused"; why: string }
  | { is: "down" }
  /** No browser page can ask it: not encrypted, on a private network, or only on Tor. */
  | { is: "elsewhere" };

/** How a relay took an event. `later`: it asked for a slower pace. `unsigned`: the person's signer didn't sign in. */
export type Took =
  | { is: "yes" }
  | { is: "no"; why: string }
  | { is: "later" }
  | { is: "silent" }
  | { is: "unsigned" }
  /** Not sent: nobody could say whether its author has deleted it. */
  | { is: "unsure" };

/** What of the person's a relay is looked over for. */
export const OWN = { profile: "profile", follows: "follow list", relays: "relay list", post: "latest post" } as const;
export type OwnWhat = keyof typeof OWN;
export type OwnEvents = Partial<Record<OwnWhat, NostrEvent>>;

const allOf = (words: string[]) =>
  words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
const listed = (what: readonly OwnWhat[]) => allOf(what.map((w) => OWN[w]));

export const hostOf = (url: string) => url.replace(/^\w+:\/\//, "").replace(/\/+$/, "");

/** What a relay or server said, short enough for a line. */
export const cutWhy = (why: string) => {
  const line = why.replace(/\s+/g, " ").trim();
  return line.length > 140 ? `${line.slice(0, 140)}…` : line;
};
const because = (why: string) => (why ? `: “${cutWhy(why)}”.` : ".");

const KIND_OF: Record<number, OwnWhat> = { 0: "profile", 3: "follows", 10002: "relays" };
const isProtected = (e: NostrEvent) => e.tags.some((t) => t[0] === "-");
const expires = (e: NostrEvent) => e.tags.some((t) => t[0] === "expiration");
/** Whether an event may be sent on by someone but its author's own app, and still stand when it lands. */
export const mayBeSent = (e: NostrEvent) => !!e.sig && !isProtected(e) && !expires(e);

/**
 * The newest of each of the person's own, of everything read: a post they deleted is none of them.
 * Where the newest may not be sent on, there is none: an older one must never go in its place.
 */
export function newestOwn(events: readonly NostrEvent[], me: string): OwnEvents {
  const mine = events.filter((e) => e.pubkey === me);
  const deleted = new Set(
    mine.filter((e) => e.kind === 5).flatMap((e) => e.tags.filter((t) => t[0] === "e").map((t) => t[1])),
  );
  const out: OwnEvents = {};
  for (const e of mine) {
    const what = KIND_OF[e.kind] ?? (e.kind === 1 && !deleted.has(e.id) && mayBeSent(e) ? "post" : undefined);
    if (what && beats(e, out[what])) out[what] = e;
  }
  for (const what of Object.keys(out) as OwnWhat[]) if (!mayBeSent(out[what]!)) delete out[what];
  return out;
}

/** What of the person's newest a relay didn't have. */
export const missingFrom = (own: OwnEvents, held: readonly NostrEvent[]): OwnWhat[] =>
  (Object.keys(OWN) as OwnWhat[]).filter((w) => own[w] && !held.some((e) => e.id === own[w]!.id));

/** What of theirs is more than a relay says it takes (NIP-11), or null. */
export function tooBigFor(
  own: OwnEvents,
  limits: { maxMessageLength: number | null; maxEventTags: number | null },
): string | null {
  for (const w of Object.keys(OWN) as OwnWhat[]) {
    const e = own[w];
    if (!e) continue;
    const size = new TextEncoder().encode(JSON.stringify(["EVENT", e])).length;
    if (limits.maxMessageLength !== null && size > limits.maxMessageLength)
      return `It takes at most ${limits.maxMessageLength.toLocaleString()} bytes, and your ${OWN[w]} is ${size.toLocaleString()}.`;
    if (limits.maxEventTags !== null && e.tags.length > limits.maxEventTags)
      return `It takes at most ${limits.maxEventTags.toLocaleString()} entries, and your ${OWN[w]} has ${e.tags.length.toLocaleString()}.`;
  }
  return null;
}

interface Part {
  level: HealthLevel;
  detail: string;
  untested?: boolean;
  down?: boolean;
}
const WORST: HealthLevel[] = ["fix", "unknown", "optional", "ok"];

/** What a relay does wrong before anything is sent to it; null where it answered. */
function trouble(answer: Answer): Part | null {
  if (answer.is === "down") return { level: "fix", detail: "We tried twice and couldn't reach it.", down: true };
  if (answer.is === "refused") return { level: "fix", detail: `It wouldn't let us read from it${because(answer.why)}` };
  if (answer.is === "elsewhere")
    return {
      level: "unknown",
      detail: "A web page can't reach it: it isn't encrypted, or isn't on the open internet.",
    };
  if (answer.is === "auth")
    return { level: "unknown", detail: "It answers only once you sign in to it.", untested: true };
  return null;
}

function tookPart(took: Took, what: string): Part | null {
  switch (took.is) {
    case "yes":
      return null;
    case "no":
      return { level: "fix", detail: `It refused ${what}${because(took.why)}` };
    case "silent":
      return { level: "fix", detail: `We tried twice, and it didn't say whether it accepted ${what}.` };
    case "later":
      return {
        level: "unknown",
        detail: "It's limiting how much we can send for now. Try again later.",
        untested: true,
      };
    case "unsigned":
      return { level: "unknown", detail: "It asks you to sign in, and your signer didn't.", untested: true };
    case "unsure":
      return {
        level: "unknown",
        detail: `It wasn't sent ${what}: your relays couldn't all say whether you deleted it.`,
      };
  }
}

export interface WriteReading {
  answer: Answer;
  missing: OwnWhat[];
  tooBig: string | null;
  /** What came of sending it what it was missing, once that was tested. */
  sent?: Partial<Record<OwnWhat, Took>>;
}

export function writePart(r: WriteReading): Part {
  // Only of one that was read: what another holds, it took, whatever it says of itself.
  if (r.tooBig && r.answer.is === "answered") return { level: "fix", detail: r.tooBig };
  if (r.sent) {
    const bad = r.missing.flatMap((w) => tookPart(r.sent![w] ?? { is: "silent" }, `your ${OWN[w]}`) ?? []);
    if (bad.length) return bad.find((p) => p.level === "fix") ?? bad[0];
    const stood = trouble(r.answer);
    if (stood) return stood;
    return r.missing.length
      ? {
          level: "ok",
          detail: `It was missing your ${listed(r.missing)}, and now has ${r.missing.length > 1 ? "them" : "it"}.`,
        }
      : { level: "ok", detail: "It has your latest." };
  }
  return (
    trouble(r.answer) ??
    (r.missing.length
      ? { level: "unknown", detail: `It doesn't have your ${listed(r.missing)}.`, untested: true }
      : { level: "ok", detail: "It has your latest." })
  );
}

export interface ReadReading {
  answer: Answer;
  /** Whether it holds something others said to the person. */
  holds: boolean;
  /** What came of sending it a reply to them. `none`: there was no reply to send. */
  sent?: Took | "none";
}

export function readPart(r: ReadReading): Part {
  const stood = trouble(r.answer);
  if (r.sent && r.sent !== "none")
    return tookPart(r.sent, "a reply to you") ?? stood ?? { level: "ok", detail: "It takes replies to you." };
  if (stood) return stood;
  if (r.holds) return { level: "ok", detail: "It has replies to you." };
  return r.sent === "none"
    ? {
        level: "unknown",
        detail: "It responds, but we couldn't find a reply from someone you follow to test it with.",
      }
    : { level: "unknown", detail: "It answers, but has no replies to you.", untested: true };
}

/** A relay of their relay list, for whichever of the two it is on it for. `about`: which of their events, by id. */
export function relayRow(
  url: string,
  parts: { write?: WriteReading; read?: ReadReading },
  about: string[] = [],
): HealthCheck {
  const both = [parts.write && writePart(parts.write), parts.read && readPart(parts.read)].filter(
    (p): p is Part => !!p,
  );
  const level = WORST.find((l) => both.some((p) => p.level === l)) ?? "unknown";
  // What is wrong, where something is; else everything that is right.
  const said = [...new Set(both.filter((p) => p.level === level).map((p) => p.detail))];
  return {
    id: `relay:${url}`,
    area: "found",
    level,
    title: hostOf(url),
    detail: said.join(" "),
    on: { list: "relays", url, use: (["write", "read"] as const).filter((side) => parts[side]) },
    ...(both.some((p) => p.down) && { down: true }),
    ...(both.some((p) => p.untested) && { untested: true }),
    ...(about.length && { about }),
  };
}

/** What a test message to an inbox relay came to. `read`: how it was found again. */
export interface InboxSent {
  took: Took;
  read?: "you" | "anyone" | "missing" | "unsigned" | "refused";
}

export function inboxRow(url: string, answer: Answer, sent?: InboxSent): HealthCheck {
  const part = ((): Part => {
    if (!sent) {
      // An inbox that asks who is asking is as it should be.
      const stood = answer.is === "auth" ? null : trouble(answer);
      return (
        stood ?? {
          level: "unknown",
          detail: "It responds, but we haven't tested it with a message yet.",
          untested: true,
        }
      );
    }
    const refused = tookPart(sent.took, "a message from someone new");
    if (refused) return refused;
    switch (sent.read) {
      case "you":
        return { level: "ok", detail: "A test message arrived, and only you can read your inbox there." };
      case "anyone":
        return {
          level: "ok",
          detail: "A test message arrived. Anyone can see that you get messages there, but not what they say.",
        };
      case "refused":
        return { level: "fix", detail: "It took a test message, but wouldn't let you in to read it." };
      case "unsigned":
        return {
          level: "unknown",
          detail: "It took a test message. Your signer didn't sign in, so reading it back isn't tested.",
          untested: true,
        };
      case "missing":
      case undefined:
        return { level: "fix", detail: "It took a test message, but didn't have it a moment later." };
    }
  })();
  return { id: `inbox:${url}`, area: "messages", title: hostOf(url), on: { list: "dm-inbox-relays", url }, ...part };
}

/** How a file server took one file. `changed`: what came back wasn't what was sent. */
export type FileTook =
  | { is: "yes" }
  | { is: "no"; why: string }
  | { is: "silent" }
  | { is: "changed" }
  | { is: "lost" }
  /** It took it, and this page wasn't let read it back. */
  | { is: "unread" };

export interface FilesSent {
  picture: FileTook;
  sealed: FileTook;
  /** A test file it wouldn't delete. */
  left: boolean;
}

export function serverRow(url: string, up: boolean, sent?: FilesSent | "unsigned" | "no-picture"): HealthCheck {
  const why = (t: FileTook) =>
    t.is === "no"
      ? `refused it${because(t.why)}`
      : t.is === "silent"
        ? "didn't answer, and we tried twice."
        : t.is === "changed"
          ? "gave back a different file."
          : "didn't have it a moment later.";
  const part = ((): Part => {
    if (!sent)
      return !up
        ? { level: "fix", detail: "We tried twice and couldn't reach it.", down: true }
        : {
            level: "unknown",
            detail: "It responds, but we haven't tested it with a file yet.",
            untested: true,
          };
    if (sent === "unsigned")
      return { level: "unknown", detail: "Your signer didn't sign, so sending a file isn't tested.", untested: true };
    if (sent === "no-picture")
      return { level: "unknown", detail: "This browser couldn't make a picture to test it with." };
    const { picture, sealed, left } = sent;
    const rest = left ? " Our small test file is still there because the server wouldn't delete it." : "";
    if (picture.is !== "yes" && picture.is !== "unread")
      return { level: "fix", detail: `When we sent a picture, it ${why(picture)}${rest}` };
    if (picture.is === "unread" || sealed.is === "unread")
      return { level: "unknown", detail: `It took a file, but wouldn't let this page read it back.${rest}` };
    // Message attachments go on to a server that takes them (lib/blossomServers `encryptedUploadServers`).
    if (sealed.is !== "yes")
      return {
        level: "optional",
        detail: `Pictures work. When we sent an encrypted file, it ${why(sealed)} Files you attach to private messages go to another server.${rest}`,
      };
    return { level: "ok", detail: `It takes pictures and encrypted files.${rest}` };
  })();
  return { id: `server:${url}`, area: "files", title: hostOf(url), on: { list: "file-servers", url }, ...part };
}

/** Where not one could be reached, it is likelier this device that is offline. */
export function unlessOffline(rows: readonly HealthCheck[], reached: boolean): HealthCheck[] {
  if (reached) return [...rows];
  return rows.map((r) => ({
    ...r,
    level: "unknown",
    detail: "We couldn't reach anything, so check your own connection.",
  }));
}
