import { useMemo, useRef } from "react";
import { ListField } from "@/components/frontPage/ListField";
import { Where } from "@/components/frontPage/Where";
import { Field, HowThisWorks, Notice } from "@/components/frontPage/yourPaper/kit";
import { SettingScreen, useDraft, type ScreenPlace } from "@/components/frontPage/yourPaper/SettingsList";
import { useOutletSuggestions } from "@/hooks/useOutletSuggestions";
import type { Saved } from "@/hooks/useScheduleEdits";
import { useTeamListed, useTeamSuggestions } from "@/hooks/useTeamSuggestions";
import { observerPlace, withObserverPlace } from "@/lib/frontPage/observerSchedule";
import { outletFor } from "@/lib/frontPage/outletSuggestions";
import type { ObserverPlace } from "@/lib/frontPage/place";
import {
  SITE_MAX,
  TEAMS_TAG,
  TOPICS_TAG,
  observerList,
  observerOutlets,
  privateSections,
  withObserverList,
  withObserverOutlets,
  withPrivateSections,
  type Outlet,
} from "@/lib/frontPage/readerSettings";
import { readTask, type TaskTags } from "@/lib/scheduledTasks";
import { checkReaderInterest } from "@/services/interestCheck";

/** What the reader asked their paper to carry. */
export interface PaperContents {
  teams: string[];
  topics: string[];
  /** The outlets they follow, each by its site and its name. */
  outlets: Outlet[];
  /** Where their weather is for. */
  place: ObserverPlace | null;
}

export function contentsOf(doc: TaskTags | null): PaperContents {
  return {
    teams: doc ? observerList(doc, TEAMS_TAG) : [],
    topics: doc ? observerList(doc, TOPICS_TAG) : [],
    outlets: doc ? observerOutlets(doc) : [],
    place: doc ? observerPlace(readTask(doc)) : null,
  };
}

/**
 * The schedule with `next` in it. Which outlets someone reads says what they read: a reader's
 * first one starts out of the copy they publish, whatever they chose for their other sections.
 */
export function withContents(doc: TaskTags, next: PaperContents): TaskTags {
  const first = observerOutlets(doc).length === 0 && next.outlets.length > 0;
  const lists = withObserverOutlets(
    withObserverList(withObserverList(doc, TEAMS_TAG, next.teams), TOPICS_TAG, next.topics),
    next.outlets,
  );
  // Only a place that changed is written: another app may keep it more finely than this one.
  const placed =
    JSON.stringify(observerPlace(readTask(doc))) === JSON.stringify(next.place)
      ? lists
      : withObserverPlace(lists, next.place);
  return first ? withPrivateSections(placed, [...privateSections(doc), "outlets"]) : placed;
}

const count = (n: number, one: string) => (n ? `${n} ${n === 1 ? one : `${one}s`}` : null);

export function contentsSay({ teams, topics, outlets, place }: PaperContents): string {
  const said = [
    count(teams.length, "team"),
    count(topics.length, "topic"),
    count(outlets.length, "outlet"),
    place && "weather",
  ].filter(Boolean);
  return said.length ? said.join(", ") : "The news from people you trust";
}

/**
 * What's in the paper beside the news: the reader's teams, topics, outlets and weather. A paper
 * printed here uses them (services/printJob); the Assistant's print doesn't read them yet, and
 * says so while it prints the mornings.
 */
export function InsideScreen({
  contents,
  reader,
  byAssistant,
  published,
  saving,
  onSave,
  place,
}: {
  contents: PaperContents;
  /** Whose paper this is: each team, topic and outlet is checked for what a print would find. */
  reader: string;
  /** The Assistant prints the mornings. */
  byAssistant: boolean;
  /** Papers printed here go on the reader's public page. */
  published: boolean;
  saving: boolean;
  onSave: (next: PaperContents) => Promise<Saved>;
  place: ScreenPlace<"readers">;
}) {
  const [draft, set] = useDraft(contents);
  const check = useMemo(
    // eslint-disable-next-line no-restricted-syntax -- relay probe: how many posts a print would find for a name; a count is kept, no event
    () => (item: string, signal: AbortSignal) => checkReaderInterest(reader, item, signal),
    [reader],
  );
  // An outlet is asked about by its site: the field holds its name, the draft knows which site that is.
  const sites = useRef<readonly Outlet[]>(draft.outlets);
  sites.current = draft.outlets;
  const checkOutlet = useMemo(
    () => (item: string, signal: AbortSignal) => {
      const site = sites.current.find((o) => o.name === item)?.site;
      if (!site) return Promise.resolve({ state: "unknown" } as const);
      // eslint-disable-next-line no-restricted-syntax -- relay probe: how many posts a print would find linking a site; a count is kept, no event
      return checkReaderInterest(reader, item, signal, site);
    },
    [reader],
  );
  const suggestTeams = useTeamSuggestions();
  const teamListed = useTeamListed();
  const { listed, suggest: suggestOutlets } = useOutletSuggestions();
  // The field holds names; what is saved is each name's outlet: the one already held, or the one just picked.
  const outletsNamed = (names: readonly string[]) =>
    names.flatMap((n) => draft.outlets.find((o) => o.name === n) ?? outletFor(n, listed) ?? []);
  // A site is followed once, under the name it was added by: another listing of it is the same
  // outlet to a paper, so it is neither offered nor added again.
  const heldAs = (site: string | undefined) => draft.outlets.find((o) => o.site === site)?.name;
  const acceptOutlet = (text: string) => {
    const outlet = outletFor(text, listed);
    return outlet ? (heldAs(outlet.site) ?? outlet.name) : null;
  };
  const offerOutlets =
    suggestOutlets && ((text: string) => suggestOutlets(text).filter((s) => !heldAs(outletFor(s.name, listed)?.site)));
  const firstOutlet = published && contents.outlets.length === 0 && draft.outlets.length > 0;

  return (
    <SettingScreen
      title="What's in it"
      place={place}
      changed={JSON.stringify(draft) !== JSON.stringify(contents)}
      saving={saving}
      onSave={() => onSave(draft)}
    >
      {byAssistant && (
        <Notice>Your Assistant's morning papers don't use these yet. Papers you print yourself do.</Notice>
      )}
      <Field label="Teams you follow">
        <ListField
          label="Teams"
          items={draft.teams}
          onChange={(teams) => set({ teams })}
          placeholder="Add a team"
          disabled={saving}
          check={check}
          suggest={suggestTeams}
          listed={teamListed}
        />
      </Field>
      <Field label="Topics you love">
        <ListField
          label="Topics"
          items={draft.topics}
          onChange={(topics) => set({ topics })}
          placeholder="Add a topic"
          disabled={saving}
          check={check}
        />
      </Field>
      <Field label="News outlets">
        <ListField
          label="Outlets"
          items={draft.outlets.map((o) => o.name)}
          onChange={(names) => set({ outlets: outletsNamed(names) })}
          placeholder="A name or web address"
          disabled={saving}
          max={SITE_MAX}
          suggest={offerOutlets}
          accept={acceptOutlet}
          refusal="Pick an outlet from the suggestions, or type its site’s address, like example.com."
          check={checkOutlet}
          quiet={(item) => (
            <>
              Nothing shared from <strong className="font-semibold">{item}</strong> by the people you trust this week.
              Keep it if it's just been quiet.
            </>
          )}
        />
        {firstOutlet && (
          <p className="text-sm text-muted-foreground" data-testid="front-page-first-outlet">
            Only you will see this section, until you change that in “Who can read it”.
          </p>
        )}
      </Field>
      <Field label="Weather for">
        <Where place={draft.place} disabled={saving} onChoose={(next) => set({ place: next })} />
        {draft.place && (
          <p className="text-sm text-muted-foreground" data-testid="front-page-where-effect">
            When you print, your browser sends this place, to within about a kilometre, to Open-Meteo for the forecast.
          </p>
        )}
      </Field>
      <HowThisWorks>
        <p>
          Each section is filled with what the people you trust posted or shared about it. If there's nothing, it's left
          out.
        </p>
        <p>
          <button
            type="button"
            className="font-medium text-brand-primary underline dark:text-brand-link"
            onClick={() => place.goTo("readers")}
          >
            Choose what other people see
          </button>
        </p>
      </HowThisWorks>
    </SettingScreen>
  );
}
