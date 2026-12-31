/**
 * The scores of the reader's teams (the schedule's `teams`), at the head of the box their news
 * is in: the last result, what is next in the league, and the place in the table.
 *
 * Set by the app, as the weather is (./weather): the figures are the source's own, no model is
 * sent them or writes one, and they are marked as the reader's (./personal), so they leave with
 * the teams of a copy that keeps those private.
 */
import {
  against,
  LICENCE,
  matchesOf,
  ordinal,
  SOURCE,
  tableOf,
  type Match,
  type TeamMatches,
  type TeamScores,
} from "@/lib/scores/season";
import type { EditionClock } from "./edition";
import { HEADED, HEADINGS, plain, sectionsOf } from "./ownSections";
import { PERSONAL_ATTR } from "./readerSettings";

/** Marks what the app set and its stylesheet, so setting scores again replaces them. */
export const SCORES_ATTR = "data-scores";

/** What a section of the reader's own is set in. */
const CONTAINERS = ".box, .band, section, aside, article";

/** A team that has neither played nor plays within this of the print has no scores that day. */
const NEAR_SEC = 7 * 86_400;

/**
 * Carried with them, as the weather's are; the house's tokens, so a look reaches them. A team
 * alone has the box's whole width: its result on one side, what is next on the other, where
 * there is room for both. The goals keep a face of their own: a look's may draw a 1 as a bare
 * stroke.
 */
export const SCORES_CSS = `
.scores{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,235px),1fr));gap:14px 26px;padding:8px 0 12px;border-bottom:1px solid var(--rule);column-span:all;font-family:var(--util);color:var(--ink-2)}
.scores-team>*{max-width:420px}
.scores-team:only-child{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,235px),1fr));gap:0 26px;align-items:end}
.scores-team:only-child .scores-match{margin-bottom:0}
.scores-team:only-child .scores-next{padding-top:6px}
.scores p{margin:0;font-family:var(--util);font-size:.78rem;line-height:1.4;color:var(--ink-2)}
.scores .scores-when{font-size:.66rem;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-3)}
.scores-match{display:grid;grid-template-columns:1fr auto;gap:1px 12px;margin:4px 0 6px;font-size:.95rem;line-height:1.35}
.scores-match .mine{font-weight:700;color:var(--ink)}
.scores-goals{font-family:"Avenir Next","Helvetica Neue",Helvetica,Arial,sans-serif;font-size:1.08rem;font-weight:700;font-variant-numeric:tabular-nums;text-align:right;color:var(--ink)}
.scores-credit{margin:0;padding-top:8px;column-span:all;font-family:var(--util);font-size:.68rem;line-height:1.4;letter-spacing:.03em;color:var(--ink-3)}
.scores-credit a{color:inherit;text-decoration:none;border-bottom:1px solid}`;

export interface ScoresPrint {
  /** The edition's clock: the reader's zone, and how times are written. */
  clock: EditionClock;
  language: string | null;
  /** When the paper prints, in seconds. */
  now: number;
}

/** The box the writer set the reader's teams in: by its mark, else by its heading. */
function teamsBox(doc: Document): Element | null {
  const marked = Array.from(doc.querySelectorAll(`[${PERSONAL_ATTR}]`)).filter(
    // A passage that cites a team's post is marked too (./personal); it isn't the box.
    (el) => el.matches(CONTAINERS) && sectionsOf(el).includes("teams"),
  );
  if (marked.length > 0) return marked[0];
  const heading = Array.from(doc.querySelectorAll(HEADINGS)).find((h) => HEADED.teams.test(plain(h)));
  return heading?.closest(CONTAINERS) ?? null;
}

/**
 * Sets `scores` in `doc`'s "Your teams". On a day the writer had nothing to say of any team
 * there is no such box: the reader's teams still played, so the scores get one, where the
 * layout puts the reader's own sections (./layout). Scores already set are replaced.
 */
export function setScores(
  doc: Document,
  scores: readonly TeamScores[] | null | undefined,
  { clock, language, now }: ScoresPrint,
): void {
  doc.querySelectorAll(`[${SCORES_ATTR}]`).forEach((el) => el.remove());
  const near = (m: Match | undefined) => !!m && Math.abs(m.at - now) <= NEAR_SEC;
  const shown = (scores ?? [])
    .map((s) => ({ ...s, matches: matchesOf(s.season, s.team.id, now) }))
    .filter(({ matches: m }) => near(m.played[0]) || near(m.waiting[0]) || near(m.coming[0]));
  if (shown.length === 0) return;

  const el = (name: string, className: string, ...inside: (Node | string)[]) => {
    const made = doc.createElement(name);
    if (className) made.className = className;
    made.append(...inside);
    return made;
  };
  const link = ({ name, href }: { name: string; href: string }) => {
    const a = doc.createElement("a");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = name;
    return a;
  };
  const days = new Intl.DateTimeFormat(language ?? "en", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: clock.zoneId,
  });
  const day = (at: number) => days.format(at * 1000);
  /** "at Aston Villa, Wed 30 Dec, 20:15" */
  const told = (m: Match, team: number) => {
    const { other, atHome } = against(m, team);
    return `${atHome ? `${other.name} at home` : `at ${other.name}`}, ${day(m.at)}, ${clock.time(m.at)}`;
  };
  const line = (label: string, says: string) => el("p", "", el("b", "", `${label}:`), ` ${says} `);

  const teamOf = ({ team, season, matches }: (typeof shown)[number] & { matches: TeamMatches }) => {
    const [last] = matches.played;
    const waiting = matches.waiting.find(near);
    const [next] = matches.coming;
    const row = tableOf(season).find((r) => r.team.id === team.id);
    const result = el("div", "scores-result");
    const ahead = el("div", "scores-next");
    if (last?.score) {
      const sides = [last.home, last.away].flatMap((side, i) => [
        el("span", side.id === team.id ? "mine" : "", side.name),
        " ",
        el("span", "scores-goals", `${last.score![i]}`),
        " ",
      ]);
      result.append(el("p", "scores-when", `Full time \u00b7 ${day(last.at)} `), el("div", "scores-match", ...sides));
    } else {
      result.append(el("div", "scores-match", el("span", "mine", team.name)));
    }
    if (waiting) ahead.append(line("No result yet", told(waiting, team.id)));
    if (next) ahead.append(line("Next in the league", told(next, team.id)));
    if (row) ahead.append(line("In the league", ordinal(row.place)));
    return el("div", "scores-team", result, ...(ahead.hasChildNodes() ? [ahead] : []));
  };

  const own = (made: HTMLElement) => {
    made.setAttribute(SCORES_ATTR, "");
    made.setAttribute(PERSONAL_ATTR, "teams");
    return made;
  };
  const set = own(el("div", "scores", ...shown.map(teamOf)));
  const asked = shown[0].season.askedAt;
  const credit = own(
    el(
      "p",
      "scores-credit",
      "Scores from ",
      link(SOURCE),
      " (",
      link(LICENCE),
      asked === null ? ")." : `), as of ${clock.time(asked)}, ${day(asked)}.`,
    ),
  );

  let box = teamsBox(doc);
  if (!box) {
    box = own(el("div", "box", el("div", "box-head", "Your teams")));
    const band = own(el("section", "band own-boxes", box));
    const folds = doc.querySelectorAll(".fold");
    if (folds.length > 0) folds[folds.length - 1].after(band);
    else (doc.querySelector(".sheet") ?? doc.body).append(band);
  } else if (!sectionsOf(box).includes("teams")) {
    box.setAttribute(PERSONAL_ATTR, [...sectionsOf(box), "teams"].join(" "));
  }
  const head = Array.from(box.children).find((child) => child.matches(HEADINGS));
  if (head) head.after(set);
  else box.prepend(set);
  box.append(credit);

  const style = own(doc.createElement("style"));
  style.textContent = SCORES_CSS;
  doc.head.append(style);
}
