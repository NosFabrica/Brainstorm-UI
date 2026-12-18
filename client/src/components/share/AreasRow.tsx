import { ChevronRight, MapPin } from "lucide-react";
import { SOFT_SELECTED_ROW } from "@/components/share/StanceControl";
import { useCommandUi } from "@/components/share/lazyCommandUi";
import { useTaggingExtras } from "@/hooks/useTags";
import { areasSaid } from "@/lib/nearCity";
import type { AreaField } from "@/lib/taggingExtras";
import type { NoteTag } from "@/services/tags";

/**
 * Under a tag the reader applied, when its tagging header asks where: the way
 * to change the areas their tagging names. Republishing their tagging with
 * new areas replaces it, since it keeps its address.
 */
export function AreasRow({ tag, onEdit }: { tag: NoteTag; onEdit: (field: AreaField) => void }) {
  const { data: extras } = useTaggingExtras({ authorPubkey: tag.authorPubkey, slug: tag.slug });
  // Drawn only inside an open picker's command menu, so its primitives are here already.
  const ui = useCommandUi();
  const field = extras?.areas;
  if (!ui || !field) return null;
  const { CommandItem } = ui;
  const mine = tag.myAreas ?? [];
  const said = mine.length ? (areasSaid(mine) ?? `${mine.length} ${mine.length === 1 ? "area" : "areas"}`) : null;
  return (
    <CommandItem
      value={`${tag.name} areas`}
      onSelect={() => onEdit(field)}
      className={SOFT_SELECTED_ROW}
      data-testid="note-tag-areas"
    >
      <MapPin className="mr-2 h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">
          {said ? `Change where "${tag.name}" applies` : `Say where "${tag.name}" applies`}
        </span>
        {said && <span className="block truncate text-[10px] text-slate-400">{said}</span>}
      </span>
      <ChevronRight className="ml-2 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
    </CommandItem>
  );
}
