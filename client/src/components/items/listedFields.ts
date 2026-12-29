/** An item's fields as its list's definition has them, by name: what a card of its own reads it through. */
import type { ConceptDefinition } from "@/lib/conceptResolution";
import { fieldCell } from "@/lib/dlistFields";

export function fieldReader(item: { tags: string[][] }, definition: ConceptDefinition) {
  return (name: string): string | null => {
    const decl = definition.fields.find((f) => f.name === name);
    return decl ? fieldCell(item, decl).value?.trim() || null : null;
  };
}
