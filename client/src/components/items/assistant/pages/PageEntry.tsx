/** What the Brainstorm Assistant's chat shows of a page it opened (lib/assistant/pages `open_page`): a link to it. */
import type { MouseEvent } from "react";
import { Link } from "wouter";
import { ownPath, type PageEntry } from "./entries";

/** Opened beside the chat, or, from the Assistant's own page (`slot`), a link to open. */
export function PageEntryLine({
  entry,
  slot,
  onOpen,
}: {
  entry: PageEntry;
  slot: boolean;
  onOpen: (e: MouseEvent) => void;
}) {
  if (!ownPath(entry.path)) return null;
  return (
    <p className="pl-8 text-xs text-slate-500 dark:text-slate-400" data-testid="assistant-page">
      {slot ? "Open " : "Opened "}
      <Link href={entry.path} onClick={onOpen} className="text-brand-link hover:underline">
        {entry.name}
      </Link>
    </p>
  );
}
