/** What a list's item says on a card of what was found, read as its own page reads it. */
import { expect, it } from "vitest";
import { conceptOfView } from "@/config/dictionary";
import type { ResolvedConcept } from "@/lib/conceptResolution";
import { listedOf } from "./listed";

const field = (name: string) => ({ name, requirement: "optional" as const, description: null });
const resolved = (view: "place" | "book", ...fields: string[]) =>
  ({
    governing: { singular: "x", plural: "xs", fields: fields.map(field), display: { facts: [] } },
    community: { coordinate: conceptOfView(view) },
    chain: ["39998:me:copy", conceptOfView(view)],
  }) as unknown as ResolvedConcept;
const item = (...tags: string[][]) => ({ id: "1", kind: 39999, pubkey: "a", created_at: 1, content: "", tags });

it("is a place by what it is and where, found by its address too", () => {
  const list = listedOf(conceptOfView("place")!, resolved("place", "name", "category", "locality", "address"))!;
  expect(list.headers).toEqual([conceptOfView("place"), "39998:me:copy"]);
  expect(
    list.read(item(["name", "Tram Coffee"], ["category", "cafe"], ["locality", "Lisbon"], ["address", "Rua Nova 1"])),
  ).toMatchObject({ title: "Tram Coffee", line: "Cafe · Lisbon", text: expect.stringContaining("Rua Nova") });
});

it("is a book by its author, found by what it is about too", () => {
  const list = listedOf(conceptOfView("book")!, resolved("book", "title"))!;
  expect(
    list.read(item(["title", "Night Trams"], ["author", "Marlow, Abel"], ["year", "1998"], ["subject", "Railways"])),
  ).toMatchObject({ title: "Night Trams", by: "Abel Marlow", line: "1998", text: expect.stringContaining("Railways") });
  expect(list.read(item(["author", "Nobody"]))).toBeNull();
});
