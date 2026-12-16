import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ListField } from "@/components/frontPage/ListField";
import { useOutletSuggestions } from "@/hooks/useOutletSuggestions";
import { useTeamListed, useTeamSuggestions } from "@/hooks/useTeamSuggestions";
import { LookPicker } from "@/components/frontPage/LookPicker";
import { Nameplate } from "@/components/frontPage/Nameplate";
import { Shown } from "@/components/frontPage/Shown";
import { MASTHEAD } from "@/lib/frontPage/edition";
import { outletFor } from "@/lib/frontPage/outletSuggestions";
import {
  MOTTO_MAX,
  NAME_MAX,
  SITE_MAX,
  oneLine,
  type LookId,
  type Outlet,
  type PersonalSection,
} from "@/lib/frontPage/readerSettings";
import { checkReaderInterest } from "@/services/interestCheck";

/** The sections this form lets the reader keep out of the paper they publish. */
export type OwnSection = "teams" | "topics" | "outlets";

export interface PaperExtras {
  /** The reader's own name for the paper; blank for the standing one. */
  name: string;
  /** The reader's own line under the name; blank for the paper's own. */
  motto: string;
  /** The look of the paper the reader publishes (lib/frontPage/looks). */
  look: LookId;
  teams: string[];
  topics: string[];
  /** The outlets the reader follows, each by its site and its name. */
  outlets: Outlet[];
  /** Which of the three the reader keeps out of the paper they publish; listed teams first. */
  keptPrivate: OwnSection[];
}

const OWN: readonly OwnSection[] = ["teams", "topics", "outlets"];

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);
const sameOutlets = (a: readonly Outlet[], b: readonly Outlet[]) =>
  a.length === b.length && a.every((o, i) => o.site === b[i].site && o.name === b[i].name);

/**
 * What makes the paper the reader's own, in the Your paper panel: its name, its look once
 * published, the teams they follow, what they love reading about
 * (lib/frontPage/readerSettings). They are edited
 * as one draft and saved together, so a few changes are one signature. A paper printed here
 * uses them (services/printJob); the Assistant's print and Amethyst's don't read them yet,
 * and the section says so.
 *
 * `schedule`: as `Where` has it. The draft starts from what the schedule holds and starts
 * again whenever that changes (a save landing, or another device's edit).
 */
export function MakeItYours({
  name,
  motto,
  look,
  teams,
  topics,
  outlets,
  keptPrivate,
  paper,
  schedule,
  saving,
  error,
  onSave,
  onUnlock,
  reader,
}: {
  name: string;
  motto: string;
  look: LookId;
  teams: readonly string[];
  topics: readonly string[];
  outlets: readonly Outlet[];
  /** Which of teams, topics and outlets the schedule keeps out of the published paper. */
  keptPrivate: readonly OwnSection[];
  /** The reader's latest paper, to preview a look on, and every section the schedule keeps out of the published one. */
  paper?: { html: string; keptPrivate: readonly PersonalSection[] } | null;
  schedule: "readable" | "locked" | "unknown";
  saving: boolean;
  error: string | null;
  onSave: (next: PaperExtras) => void;
  /** Open a locked schedule from here, as the Delivery card's Unlock does. */
  onUnlock?: () => void;
  /** Whose paper this is: with it, each team and topic is checked for what a print would find. */
  reader?: string | null;
}) {
  const check = useMemo(
    // eslint-disable-next-line no-restricted-syntax -- relay probe: how many posts a print would find for a name; a count is kept, no event
    () => (reader ? (item: string, signal: AbortSignal) => checkReaderInterest(reader, item, signal) : undefined),
    [reader],
  );
  // An outlet is asked about by its site: the field holds its name, the draft knows which site that is.
  const sites = useRef<readonly Outlet[]>(outlets);
  const checkOutlet = useMemo(
    () =>
      reader
        ? (item: string, signal: AbortSignal) => {
            const site = sites.current.find((o) => o.name === item)?.site;
            if (!site) return Promise.resolve({ state: "unknown" } as const);
            // eslint-disable-next-line no-restricted-syntax -- relay probe: how many posts a print would find linking a site; a count is kept, no event
            return checkReaderInterest(reader, item, signal, site);
          }
        : undefined,
    [reader],
  );
  const suggestTeams = useTeamSuggestions();
  const teamListed = useTeamListed();
  const { listed, suggest: suggestOutlets } = useOutletSuggestions();
  const [draft, setDraft] = useState<PaperExtras>({
    name,
    motto,
    look,
    teams: [...teams],
    topics: [...topics],
    outlets: [...outlets],
    keptPrivate: [...keptPrivate],
  });
  const held = JSON.stringify([name, motto, teams, topics, keptPrivate, outlets, look]);
  useEffect(() => {
    const [n, m, t, o, k, u, l] = JSON.parse(held) as [
      string,
      string,
      string[],
      string[],
      OwnSection[],
      Outlet[],
      LookId,
    ];
    setDraft({ name: n, motto: m, look: l, teams: t, topics: o, outlets: u, keptPrivate: k });
  }, [held]);
  sites.current = draft.outlets;
  const show = (section: OwnSection, shown: boolean) =>
    setDraft((d) => ({
      ...d,
      keptPrivate: OWN.filter((s) => (s === section ? !shown : d.keptPrivate.includes(s))),
    }));
  // The field holds names; what is saved is each name's outlet: the one already held, or the one just picked.
  const outletsNamed = (names: readonly string[], had: readonly Outlet[]) =>
    names.flatMap((n) => had.find((o) => o.name === n) ?? outletFor(n, listed) ?? []);
  // Which outlets someone reads says what they read. A reader's first one starts out of the paper
  // they publish, whatever they chose for their other sections; the switch beside it is theirs.
  const withOutlets = (d: PaperExtras, next: Outlet[]): PaperExtras => {
    const first = outlets.length === 0 && d.outlets.length === 0 && next.length > 0;
    return {
      ...d,
      outlets: next,
      keptPrivate: first ? OWN.filter((s) => s === "outlets" || d.keptPrivate.includes(s)) : d.keptPrivate,
    };
  };
  // A site is followed once, under the name it was added by: another listing of it is the same
  // outlet to a paper, so it is neither offered nor added again.
  const heldAs = (site: string | undefined) => draft.outlets.find((o) => o.site === site)?.name;
  const acceptOutlet = (text: string) => {
    const outlet = outletFor(text, listed);
    return outlet ? (heldAs(outlet.site) ?? outlet.name) : null;
  };
  const offerOutlets =
    suggestOutlets && ((text: string) => suggestOutlets(text).filter((s) => !heldAs(outletFor(s.name, listed)?.site)));
  const nameId = useId();
  const mottoId = useId();

  if (schedule !== "readable") {
    return schedule === "locked" ? (
      <div className="space-y-2" data-testid="front-page-yours-locked">
        <p className="text-sm text-muted-foreground">
          Your paper's name, look, teams, topics and outlets are locked with your schedule.
        </p>
        {onUnlock && (
          <Button
            size="sm"
            variant="secondary"
            onClick={onUnlock}
            aria-label="Unlock to edit your paper's name, look, teams, topics and outlets"
          >
            <Lock /> Unlock to edit
          </Button>
        )}
      </div>
    ) : (
      <p className="text-sm text-muted-foreground" data-testid="front-page-yours-unknown">
        Your paper's name, look, teams, topics and outlets show here once your schedule has been read.
      </p>
    );
  }

  const next: PaperExtras = {
    ...draft,
    name: oneLine(draft.name, NAME_MAX),
    motto: oneLine(draft.motto, MOTTO_MAX),
  };
  const changed =
    next.name !== name ||
    next.motto !== motto ||
    next.look !== look ||
    !same(next.teams, teams) ||
    !same(next.topics, topics) ||
    !sameOutlets(next.outlets, outlets) ||
    !same(next.keptPrivate, keptPrivate);
  return (
    <div className="space-y-4" data-testid="front-page-yours">
      <Nameplate name={next.name} motto={next.motto} />
      <div className="space-y-1.5">
        <label htmlFor={nameId} className="text-xs font-medium text-muted-foreground">
          Paper's name
        </label>
        <Input
          id={nameId}
          value={draft.name}
          maxLength={NAME_MAX}
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          placeholder={MASTHEAD}
          autoComplete="off"
          disabled={saving}
          className="h-9"
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={mottoId} className="text-xs font-medium text-muted-foreground">
          Tagline
        </label>
        <Input
          id={mottoId}
          value={draft.motto}
          maxLength={MOTTO_MAX}
          onChange={(e) => setDraft((d) => ({ ...d, motto: e.target.value }))}
          placeholder="The line under the name"
          autoComplete="off"
          disabled={saving}
          className="h-9"
        />
      </div>
      <LookPicker
        look={draft.look}
        onChange={(picked) => setDraft((d) => ({ ...d, look: picked }))}
        name={name}
        paper={
          paper && {
            html: paper.html,
            keptPrivate: [...paper.keptPrivate.filter((s) => s === "weather"), ...draft.keptPrivate],
          }
        }
        disabled={saving}
      />
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-muted-foreground">Teams you follow</span>
          <Shown
            section="teams"
            shown={!draft.keptPrivate.includes("teams")}
            disabled={saving}
            onChange={(on) => show("teams", on)}
          />
        </div>
        <ListField
          label="Teams"
          items={draft.teams}
          onChange={(list) => setDraft((d) => ({ ...d, teams: list }))}
          placeholder="A team you follow"
          disabled={saving}
          check={check}
          suggest={suggestTeams}
          listed={teamListed}
        />
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-muted-foreground">What you love reading about</span>
          <Shown
            section="topics"
            shown={!draft.keptPrivate.includes("topics")}
            disabled={saving}
            onChange={(on) => show("topics", on)}
          />
        </div>
        <ListField
          label="Topics"
          items={draft.topics}
          onChange={(list) => setDraft((d) => ({ ...d, topics: list }))}
          placeholder="A topic"
          disabled={saving}
          check={check}
        />
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-muted-foreground">Outlets you follow</span>
          <Shown
            section="outlets"
            shown={!draft.keptPrivate.includes("outlets")}
            disabled={saving}
            onChange={(on) => show("outlets", on)}
          />
        </div>
        <ListField
          label="Outlets"
          items={draft.outlets.map((o) => o.name)}
          onChange={(list) => setDraft((d) => withOutlets(d, outletsNamed(list, d.outlets)))}
          placeholder="An outlet, or its site's address"
          disabled={saving}
          max={SITE_MAX}
          suggest={offerOutlets}
          accept={acceptOutlet}
          refusal="Pick an outlet from the suggestions, or type its site’s address, like example.com."
          check={checkOutlet}
          quiet={(item) => (
            <>
              Nothing shared from <strong className="font-semibold">{item}</strong> by the people you trust this week.
              Keep it if it has only been quiet.
            </>
          )}
        />
      </div>
      <div className="flex items-center gap-3">
        <Button size="sm" onClick={() => onSave(next)} disabled={saving || !changed}>
          Save
        </Button>
        {saving && (
          <span
            className="flex items-center gap-1.5 text-xs text-muted-foreground"
            data-testid="front-page-yours-saving"
          >
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> Saving for your other apps…
          </span>
        )}
      </div>
      {!saving && error && (
        <p className="text-xs text-amber-700 dark:text-amber-400" role="alert">
          Not saved: {error}
        </p>
      )}
      <p className="text-xs text-muted-foreground" data-testid="front-page-yours-note">
        Papers you print here use these: your name and tagline on the paper, what the people you trust said about your
        topics and teams, and what they shared from your outlets. A private section is left out of the paper you
        publish, from the next one, and is read on this device only. Your Assistant and Amethyst don't use these yet.
      </p>
    </div>
  );
}
