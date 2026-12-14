import { useMemo } from "react";
import { observerList } from "@/config/dictionary";
import { useListItems } from "@/hooks/useConceptItems";
import { parseCoordinate } from "@/lib/dlistFields";
import {
  isListed,
  suggestTeams,
  teamsFromItems,
  type Team,
  type TeamSuggestion,
} from "@/lib/frontPage/teamSuggestions";

const NONE: string[] = [];

/** The Sports Teams list (config/dictionary `observerList`), as the teams its own author filed. */
function useListedTeams(): Team[] {
  const list = observerList("teams");
  const { data } = useListItems(list ? [list] : NONE);
  const author = list ? parseCoordinate(list)?.pubkey : undefined;
  return useMemo(() => (author && data ? teamsFromItems(data.items, author) : []), [author, data]);
}

/**
 * What the Observer's Teams field offers as a reader types: teams from the Sports Teams list
 * (config/dictionary `observerList`), filed by the list's own author. Undefined while there is
 * nothing to offer, and the field is then the plain one it always was.
 */
export function useTeamSuggestions(): ((text: string) => TeamSuggestion[]) | undefined {
  const teams = useListedTeams();
  return useMemo(() => (teams.length ? (text: string) => suggestTeams(teams, text) : undefined), [teams]);
}

/**
 * Whether a name in the Teams field is one that list holds, so a week with nothing about it
 * isn't put down to its spelling. Undefined while there is no list to go by.
 */
export function useTeamListed(): ((name: string) => boolean) | undefined {
  const teams = useListedTeams();
  return useMemo(() => (teams.length ? (name: string) => isListed(teams, name) : undefined), [teams]);
}
