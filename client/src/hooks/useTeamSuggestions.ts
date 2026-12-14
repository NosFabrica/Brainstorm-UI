import { useMemo } from "react";
import { observerList } from "@/config/dictionary";
import { useListItems } from "@/hooks/useConceptItems";
import { parseCoordinate } from "@/lib/dlistFields";
import { suggestTeams, teamsFromItems, type TeamSuggestion } from "@/lib/frontPage/teamSuggestions";

const NONE: string[] = [];

/**
 * What the Observer's Teams field offers as a reader types: teams from the Sports Teams list
 * (config/dictionary `observerList`), filed by the list's own author. Undefined while there is
 * nothing to offer, and the field is then the plain one it always was.
 */
export function useTeamSuggestions(): ((text: string) => TeamSuggestion[]) | undefined {
  const list = observerList("teams");
  const { data } = useListItems(list ? [list] : NONE);
  const author = list ? parseCoordinate(list)?.pubkey : undefined;
  const teams = useMemo(() => (author && data ? teamsFromItems(data.items, author) : []), [author, data]);
  return useMemo(() => (teams.length ? (text: string) => suggestTeams(teams, text) : undefined), [teams]);
}
