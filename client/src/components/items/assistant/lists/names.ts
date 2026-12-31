/** Names as people write them, for telling whether two are of one thing. */
import type { Thing } from "@/services/wikidata";

/** A name with its case, accents and punctuation set aside. */
export const plain = (said: string | null | undefined): string =>
  (said ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export const sentence = (said: string) => said.charAt(0).toUpperCase() + said.slice(1);

/** Other names a thing goes by, as many as a line holds: no web address, no slogan, none said already (`as`). */
export function otherNames({ aliases }: Thing, said: string[], as: (name: string) => string = plain): string {
  const heard = new Set(said.map(as));
  return aliases
    .filter((a) => a.length <= 40 && !/[,:;()]|\S\.[a-z]{2,}$/i.test(a) && !heard.has(as(a)) && heard.add(as(a)))
    .slice(0, 5)
    .join(", ");
}
