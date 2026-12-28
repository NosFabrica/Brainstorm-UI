/**
 * Naming someone in the box an answer is written in: `@` and the start of a name asks who it is
 * (usePeopleSearch, ranked through the reader's own trust), and the one picked is tagged when it is
 * published (lib/postTemplate `people`). A name nobody was picked for stays a word.
 */
import { useState, type KeyboardEvent, type RefObject } from "react";
import { personLabel, usePeopleSearch } from "@/components/messages/usePeopleSearch";
import type { PostPerson } from "@/lib/postTemplate";
import type { SearchResult } from "@/lib/profileSearch";

const SHOWN_MOST = 5;
/** An `@` at a word's start, and the name so far, up to the cursor. */
const NAMING = /(?:^|[\s(])@([\p{L}\p{N}_.-]{2,30})$/u;

export function useNaming({
  me,
  box,
  text,
  people,
  onChange,
}: {
  me: string;
  box: RefObject<HTMLTextAreaElement>;
  text: string;
  people: PostPerson[];
  onChange: (text: string, people: PostPerson[]) => void;
}) {
  // Where the cursor is: what is being named is what stands before it.
  const [at, setAt] = useState<number | null>(null);
  const [index, setIndex] = useState(0);
  // Escape puts the names away until another is begun.
  const [letGo, setLetGo] = useState<string | null>(null);
  const typed = at === null ? undefined : NAMING.exec(text.slice(0, at))?.[1];
  const query = typed && typed !== letGo ? typed : "";
  const { people: found } = usePeopleSearch(query, me, { limit: SHOWN_MOST });
  const shown = found.slice(0, SHOWN_MOST);
  const chosen = Math.min(index, Math.max(0, shown.length - 1));

  const pick = (person: SearchResult) => {
    if (at === null || !query) return;
    const name = personLabel(person).replace(/\s+/g, " ").trim();
    // Two people of one name can't both be told by it: the second is written as who they are.
    const taken = people.some((p) => p.name.toLowerCase() === name.toLowerCase() && p.pubkey !== person.pubkey);
    const start = at - query.length - 1;
    const word = taken ? `nostr:${person.npub} ` : `@${name} `;
    const next = text.slice(0, start) + word + text.slice(at).replace(/^ /, "");
    onChange(
      next,
      taken || people.some((p) => p.pubkey === person.pubkey && p.name === name)
        ? people
        : [...people, { name, pubkey: person.pubkey, called: name, choices: [] }],
    );
    setAt(null);
    const cursor = start + word.length;
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(cursor, cursor);
    });
  };

  return {
    shown,
    chosen,
    pick,
    /** Where the cursor went. */
    moved: () => {
      setAt(box.current?.selectionStart ?? null);
      setIndex(0);
    },
    /** A key the names take, while they show. True where they took it. */
    key: (e: KeyboardEvent): boolean => {
      if (!shown.length || e.nativeEvent.isComposing) return false;
      if (e.key === "ArrowDown") setIndex((chosen + 1) % shown.length);
      else if (e.key === "ArrowUp") setIndex((chosen - 1 + shown.length) % shown.length);
      else if ((e.key === "Enter" && !e.metaKey && !e.ctrlKey) || e.key === "Tab") pick(shown[chosen]);
      else if (e.key === "Escape") setLetGo(query);
      else return false;
      e.preventDefault();
      e.stopPropagation();
      return true;
    },
  };
}
