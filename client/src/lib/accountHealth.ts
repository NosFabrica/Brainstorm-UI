/**
 * Whether an account is healthy: what was read of it (services/assistant/health), judged. Pure.
 *
 * The verdict is decided here and never by the chat's model. Every reading can be missing, and one
 * that is missing is `unknown`: a server or a relay that didn't answer never reads as "fine", nor as
 * something to fix.
 */
import { scoreAge } from "@/lib/scoreAge";
import type { Nip05Status } from "@/lib/nip05";

export type HealthLevel = "fix" | "unknown" | "optional" | "ok";
export type HealthArea = "safety" | "found" | "scores" | "messages" | "files";

/** The lists whose relays and servers are each checked, by their key in lib/assistant/settings/catalog. */
export type CheckedList = "relays" | "dm-inbox-relays" | "file-servers";

export interface HealthCheck {
  id: string;
  area: HealthArea;
  level: HealthLevel;
  title: string;
  /** What was found, for the person. */
  detail: string;
  /** The page that puts it right (lib/assistant/pages/catalog key). */
  page?: string;
  /** The relay or server it is of, and the list that names it. */
  on?: { list: CheckedList; url: string; use?: ("write" | "read")[] };
  /** Nothing answers there. */
  down?: boolean;
  /** Down, and the rest of its list does without it: taking it off is all there is to do. */
  removable?: boolean;
  /** To put right before anything else. */
  urgent?: boolean;
  /** Only sending something would tell (`Test sending`). */
  untested?: boolean;
  /** The person's events this is about, by id: all there were for a test, what is missing for a look. */
  about?: string[];
}

export interface HealthRead {
  checks: HealthCheck[];
  /** When the account was read, and when sending was last tested. Milliseconds. */
  at: number;
  testedAt?: number;
}

export type HealthVerdict = "urgent" | "needs-fixing" | "nothing-wrong-found" | "healthy";

const ORDER: Record<HealthLevel, number> = { fix: 0, unknown: 1, optional: 2, ok: 3 };

/** The worst first; within a level, as they were made. */
export const worstFirst = (checks: readonly HealthCheck[]): HealthCheck[] =>
  [...checks].sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || ORDER[a.level] - ORDER[b.level]);

/** "healthy" only where everything was read, and nothing is wrong. */
export function verdictOf(checks: readonly HealthCheck[]): HealthVerdict {
  if (checks.some((c) => c.urgent)) return "urgent";
  if (checks.some((c) => c.level === "fix")) return "needs-fixing";
  return checks.some((c) => c.level === "unknown") ? "nothing-wrong-found" : "healthy";
}

export const VERDICT_SAID: Record<HealthVerdict, string> = {
  urgent: "Something needs your attention now",
  "needs-fixing": "A few things to fix",
  "nothing-wrong-found": "Nothing wrong found, but not everything could be checked",
  healthy: "Your account is healthy",
};

/**
 * A fresh look with what an earlier test of sending found (`tested`), where the look alone can't tell.
 * What it can tell, it says itself: a relay that is down now is down, however well it took things then.
 */
export const withTested = (checks: readonly HealthCheck[], tested: readonly HealthCheck[]): HealthCheck[] =>
  checks.map((c) => (c.untested && tested.find((t) => t.id === c.id && stands(t, c))) || c);

/** A test's row that found something out, about the same events: one changed since is one it never saw. */
const stands = (tested: HealthCheck, now: HealthCheck) =>
  (!tested.untested || tested.level === "fix") && (now.about ?? []).every((id) => tested.about?.includes(id));

/** Another on its list answers, and for a relay, on each side (where they post, where they're answered) it is on it for. */
function doneWithout(c: HealthCheck, checks: readonly HealthCheck[]): boolean {
  const { list, use = [] } = c.on!;
  const works = checks.filter(
    (o) => o.id !== c.id && o.on?.list === list && o.level !== "fix" && (o.level !== "unknown" || o.untested),
  );
  return works.length > 0 && use.every((side) => works.some((o) => o.on!.use?.includes(side)));
}

/**
 * What the rest of a list says of each on it. A list none of whose relays or servers works is urgent;
 * one bad one of several is not, and one that is down may simply go.
 */
export function markLists(checks: readonly HealthCheck[]): HealthCheck[] {
  const dead = (list: CheckedList) => {
    const rows = checks.filter((c) => c.on?.list === list);
    return rows.length > 0 && rows.every((c) => c.level === "fix");
  };
  // Files have servers to fall back to.
  const urgent = new Set<CheckedList>((["relays", "dm-inbox-relays"] as const).filter(dead));
  return checks.map((c) => {
    if (!c.on) return c;
    const { urgent: _urgent, removable: _removable, ...rest } = c;
    return {
      ...rest,
      ...(urgent.has(c.on.list) && { urgent: true }),
      ...(c.level === "fix" && c.down && doneWithout(c, checks) && { removable: true }),
    };
  });
}

/** What is read of an account besides its relays and servers. Undefined: it couldn't be read. */
export interface AccountReadings {
  compromised?: boolean;
  /** Past the house's threshold of reports: how others see them, not their own perspective. */
  flagged?: boolean;
  /** `elsewhere`: their signer or extension keeps the key. */
  backup: "elsewhere" | "done" | "recovery-password" | "download";
  /** Null: they have none. */
  profile?: { name: boolean; picture: boolean; nip05?: string; nip05Status?: Nip05Status } | null;
  follows?: number;
  /** Null: never calculated. */
  run?: {
    status?: unknown;
    internal_publication_status?: unknown;
    ta_status?: unknown;
    updatedAt: number | null;
  } | null;
  /** Who publishes their scores (lib/nip85Declaration `activationOf`). */
  scores?: "brainstorm" | "incomplete" | "elsewhere" | "none";
  /** How many each list names. */
  lists: Partial<Record<CheckedList, number>>;
}

const said = (s: unknown) => (typeof s === "string" ? s.toLowerCase() : "");

function safety(r: AccountReadings): HealthCheck[] {
  const area = "safety" as const;
  return [
    r.compromised === undefined
      ? {
          id: "compromised",
          area,
          level: "unknown",
          title: "Key reported stolen",
          detail: "Couldn't be checked just now.",
        }
      : r.compromised
        ? {
            id: "compromised",
            area,
            level: "fix",
            urgent: true,
            title: "Your key is marked as compromised",
            detail: "Our records say someone else has your key. If that's wrong, tell support.",
            page: "support",
          }
        : { id: "compromised", area, level: "ok", title: "Your key", detail: "Not marked as compromised." },
    r.flagged === undefined
      ? { id: "flagged", area, level: "unknown", title: "Reports", detail: "Couldn't be checked just now." }
      : r.flagged
        ? {
            id: "flagged",
            area,
            level: "fix",
            urgent: true,
            title: "Your account is flagged",
            detail: "Enough verified people reported it for Brainstorm to show a warning to others.",
            page: "support",
          }
        : { id: "flagged", area, level: "ok", title: "Reports", detail: "Your account isn't flagged." },
    r.backup === "recovery-password" || r.backup === "download"
      ? {
          id: "backup",
          area,
          level: "fix",
          urgent: true,
          title: "Your key isn't backed up",
          detail:
            "It's only in this browser. If you lose the browser or clear its data, you lose the account for good.",
          page: "settings-backup",
        }
      : {
          id: "backup",
          area,
          level: "ok",
          title: "Key backup",
          detail:
            r.backup === "elsewhere"
              ? "Your signer keeps your key."
              : "You were given a backup, or signed in with a key you already had. Make sure you still have it.",
        },
  ];
}

function profileChecks({ profile }: AccountReadings): HealthCheck[] {
  const area = "found" as const;
  const page = "settings-profile";
  if (profile === undefined)
    return [{ id: "profile", area, level: "unknown", title: "Your profile", detail: "Your relays didn't answer." }];
  if (!profile?.name)
    return [
      {
        id: "profile",
        area,
        level: "fix",
        title: profile ? "Your profile has no name" : "You have no profile",
        detail: "People see a key where your name would be.",
        page,
      },
    ];
  const { nip05, nip05Status } = profile;
  return [
    profile.picture
      ? { id: "profile", area, level: "ok", title: "Your profile", detail: "It has a name and a picture." }
      : { id: "profile", area, level: "optional", title: "Add a picture", detail: "Your profile has none.", page },
    !nip05
      ? {
          id: "nip05",
          area,
          level: "optional",
          title: "Get a Nostr address",
          detail: "A name like you@example.com that people can find you by.",
          page,
        }
      : nip05Status === "verified"
        ? { id: "nip05", area, level: "ok", title: "Your Nostr address", detail: `${nip05} points to you.` }
        : nip05Status === "invalid"
          ? {
              id: "nip05",
              area,
              level: "fix",
              title: "Your Nostr address doesn't point to you",
              detail: `${nip05} doesn't name your account, so no check is shown beside it.`,
              page,
            }
          : {
              id: "nip05",
              area,
              level: "unknown",
              title: "Your Nostr address",
              detail: `${nip05}'s site couldn't be reached.`,
            },
  ];
}

function listChecks({ lists }: AccountReadings): HealthCheck[] {
  const missing = (
    list: CheckedList,
    area: HealthArea,
    level: HealthLevel,
    title: string,
    detail: string,
    page?: string,
  ): HealthCheck[] =>
    lists[list] === undefined
      ? [{ id: `list-${list}`, area, level: "unknown", title, detail: "Your relays didn't answer." }]
      : lists[list] === 0
        ? [{ id: `list-${list}`, area, level, title, detail, page }]
        : [];
  return [
    ...missing(
      "relays",
      "found",
      "fix",
      "Your relay list",
      "You have none, so other apps have to guess where your posts are. Ask me to add relays.",
    ),
    ...missing(
      "dm-inbox-relays",
      "messages",
      "optional",
      "Private messages",
      "They're off, so nobody can message you.",
      "settings-messages",
    ),
    ...missing(
      "file-servers",
      "files",
      "optional",
      "Your file servers",
      "You haven't picked any, so Brainstorm chooses where your files go.",
      "settings-file-servers",
    ),
  ];
}

function scoreChecks({ follows, run, scores }: AccountReadings, now: number): HealthCheck[] {
  const area = "scores" as const;
  const out: HealthCheck[] = [
    follows === undefined
      ? { id: "follows", area, level: "unknown", title: "Who you follow", detail: "Your relays didn't answer." }
      : follows === 0
        ? {
            id: "follows",
            area,
            level: "fix",
            title: "You follow nobody",
            detail: "Your trust scores start from the people you follow.",
            page: "setup",
          }
        : { id: "follows", area, level: "ok", title: "Who you follow", detail: `${follows.toLocaleString()} people.` },
  ];
  if (scores === "elsewhere") {
    out.push({
      id: "provider",
      area,
      level: "ok",
      title: "Your trust scores",
      detail: "Published by another provider you chose.",
    });
    return out;
  }
  out.push(
    scores === undefined
      ? { id: "provider", area, level: "unknown", title: "Who publishes your scores", detail: "Couldn't be read." }
      : scores === "brainstorm"
        ? {
            id: "provider",
            area,
            level: "ok",
            title: "Who publishes your scores",
            detail: "Your Brainstorm Assistant publishes them, and other apps can find them.",
          }
        : {
            id: "provider",
            area,
            level: "fix",
            title: scores === "none" ? "Brainstorm isn't activated" : "Your activation needs an update",
            detail:
              scores === "none"
                ? "Other apps can't find your trust scores."
                : "Other apps can find only some of your trust scores.",
            page: "setup-activate",
          },
  );
  out.push(runCheck(run, now));
  return out;
}

function runCheck(run: AccountReadings["run"], now: number): HealthCheck {
  const base = { id: "run", area: "scores" as const, title: "Your trust scores" };
  const page = "dashboard";
  if (run === undefined) return { ...base, level: "unknown", detail: "Couldn't be read just now." };
  if (!run) return { ...base, level: "fix", detail: "They haven't been calculated yet.", page };
  if (said(run.status) === "failure" || said(run.internal_publication_status) === "failure")
    return { ...base, level: "fix", detail: "The last calculation failed.", page };
  // Calculated is not published: this one looks like "publishing" for ever elsewhere.
  if (said(run.ta_status) === "failure")
    return { ...base, level: "fix", detail: "They were calculated, but publishing them failed.", page };
  if (said(run.internal_publication_status) !== "success" || said(run.ta_status) !== "success")
    return { ...base, level: "ok", detail: "Being calculated now." };
  const age = scoreAge(run.updatedAt === null ? null : new Date(run.updatedAt), now);
  if (!age) return { ...base, level: "ok", detail: "Calculated and published." };
  return age.stale
    ? { ...base, level: "fix", detail: `They are ${age.old}. Calculate them again.`, page }
    : { ...base, level: "ok", detail: `Calculated ${age.label}.` };
}

/** Everything but the relays and servers themselves (lib/relayHealth). */
export function accountChecks(readings: AccountReadings, now = Date.now()): HealthCheck[] {
  return [...safety(readings), ...profileChecks(readings), ...listChecks(readings), ...scoreChecks(readings, now)];
}
