/**
 * docs/assistant/OBSERVER-SETTINGS-ASK.md tells the Observer service how to read what a reader
 * chose for their paper. Its cases are read here by this app's own readers, so the two can't come
 * to say different things.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  LOOKS,
  TEAMS_TAG,
  TOPICS_TAG,
  observerList,
  observerLook,
  observerMasthead,
  observerMotto,
  observerOutlets,
  privateSections,
} from "./readerSettings";

const DOCS = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../docs/assistant");
const read = (file: string) => readFileSync(resolve(DOCS, file), "utf8");

interface Case {
  why: string;
  tags: string[][];
  reads: Record<string, unknown>;
}
const cases = JSON.parse(read("observer-settings.cases.json")) as Case[];

describe("the reader's settings, as the Observer service is told to read them", () => {
  it.each(cases.map((c) => [c.why, c] as const))("%s", (_why, { tags, reads }) => {
    const doc = { public: [], private: tags };
    expect({
      topics: observerList(doc, TOPICS_TAG),
      teams: observerList(doc, TEAMS_TAG),
      outlets: observerOutlets(doc),
      masthead: observerMasthead(doc),
      motto: observerMotto(doc),
      look: observerLook(doc),
      private: privateSections(doc),
    }).toEqual(reads);
  });

  it("shows the first case as its example, and names every look", () => {
    const spec = read("OBSERVER-SETTINGS-ASK.md");
    const example = /```json\n([\s\S]*?)```/.exec(spec)?.[1] ?? "null";
    expect(JSON.parse(example)).toEqual(cases[0].tags);
    for (const look of LOOKS) expect(spec).toContain(`\`${look}\``);
  });
});
