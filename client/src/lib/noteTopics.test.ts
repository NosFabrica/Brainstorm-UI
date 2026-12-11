import { describe, expect, it } from "vitest";
import { layoutNotes, planNoteTopics, type TopicEvent } from "@/lib/noteTopics";

const AUTHOR = "a".repeat(64);
let seq = 0;
/** A note `ageMin` minutes old. Ids are unique per call. */
function note(
  content: string,
  opts: { tags?: string[] | string[][]; ageMin?: number; kind?: number } = {},
): TopicEvent {
  seq += 1;
  const tags = (opts.tags ?? []).map((t) => (Array.isArray(t) ? t : ["t", t]));
  return {
    id: seq.toString(16).padStart(64, "0"),
    pubkey: AUTHOR,
    kind: opts.kind ?? 1,
    created_at: 1_800_000_000 - (opts.ageMin ?? seq) * 60,
    content,
    tags,
  };
}
/** Distinct words for distinct posts: the ritual rule reads letters, not numbers. */
const WORDS = [
  "apple",
  "brook",
  "cedar",
  "delta",
  "ember",
  "fjord",
  "grove",
  "heron",
  "inlet",
  "juniper",
  "kestrel",
  "lagoon",
  "meadow",
  "nectar",
  "orchid",
  "prairie",
  "quartz",
  "ridge",
  "sorrel",
  "thicket",
];
const w = (i: number) => WORDS[i % WORDS.length];
const reply = (content: string) => note(content, { tags: [["e", "f".repeat(64), "", "reply"]] });
/** A Flipboard-through-Mostr post: a headline, the link, and the magazine it was posted into. */
const bridged = (headline: string, url: string, section: string) =>
  note(`${headline}\n${url}\n\nPosted into ${section} nostr:nprofile1qqsexample`);

describe("planNoteTopics", () => {
  it("finds nothing in an author who doesn't tag", () => {
    const notes = [...Array.from({ length: 12 }, (_, i) => note(`Thinking out loud about ${w(i)}`)), reply("agreed")];
    const plan = planNoteTopics(notes);
    expect(plan.postCount).toBe(12);
    expect(plan.blocks).toEqual([]);
    expect(plan.more).toEqual([]);
    expect(plan.top).toBeNull();
  });

  it("makes blocks of the hashtags an author uses often, and leaves rare ones out", () => {
    const notes = [
      ...Array.from({ length: 6 }, (_, i) => note(`Stacking sats near the ${w(i)} today`, { tags: ["bitcoin"] })),
      ...Array.from({ length: 5 }, (_, i) => note(`Dinner of ${w(i + 7)} from the garden`, { tags: ["Foodstr"] })),
      ...Array.from({ length: 3 }, (_, i) => note(`A small question about ${w(i + 3)}`, { tags: ["asknostr"] })),
      note("Once only", { tags: ["rare"] }),
      ...Array.from({ length: 16 }, (_, i) => note(`Untagged thought on ${w(i)}`)),
    ];
    const plan = planNoteTopics(notes);
    expect(plan.blocks.map((b) => b.label)).toEqual(["#bitcoin", "#foodstr"]);
    expect(plan.more.map((t) => t.label)).toEqual(["#asknostr"]);
  });

  it("ignores a tag on every post, and a ritual", () => {
    const constant = Array.from({ length: 20 }, (_, i) =>
      note(`Headline about the ${w(i)} story`, { tags: ["twitter"] }),
    );
    expect(planNoteTopics(constant).blocks).toEqual([]);

    const ritual = [
      ...Array.from({ length: 6 }, () => note("GM friends, have a great day", { tags: ["gm"] })),
      ...Array.from({ length: 10 }, (_, i) => note(`Something else about ${w(i)}`)),
    ];
    expect(planNoteTopics(ritual).blocks).toEqual([]);
  });

  it("reads an author who tags by their hashtags first, many tags a post or not", () => {
    // Every post filed in a bridge's section, most also tagged, with many tags each.
    const many = (i: number) => Array.from({ length: (i % 4) + 1 }, (_, j) => `aside${i}x${j}`);
    const notes = Array.from({ length: 24 }, (_, i) =>
      note(`Story about the ${w(i)} ${w(i + 3)}\nhttps://news.example/${i}\n\nPosted into Section${i % 2} nostr:x`, {
        tags: i < 8 ? ["farming", ...many(i)] : i < 14 ? ["cooking"] : [],
      }),
    );
    const plan = planNoteTopics(notes);
    expect(plan.blocks.map((b) => b.label)).toEqual(["#farming", "#cooking", "Section0", "Section1"]);
  });

  it("lets a feed that rarely tags lead with its sections", () => {
    const notes = Array.from({ length: 24 }, (_, i) =>
      note(`Story about the ${w(i)} ${w(i + 3)}\nhttps://news.example/${i}\n\nPosted into Section${i % 2} nostr:x`, {
        tags: i < 5 ? ["farming"] : [],
      }),
    );
    expect(planNoteTopics(notes).blocks.map((b) => b.label)).toEqual(["Section0", "Section1", "#farming"]);
  });

  it("merges one word's forms into one topic", () => {
    const notes = [
      ...Array.from({ length: 5 }, (_, i) => note(`Star sighting at the ${w(i)}`, { tags: ["celebrities"] })),
      ...Array.from({ length: 3 }, (_, i) => note(`Another sighting near ${w(i + 9)}`, { tags: ["celebrity"] })),
      ...Array.from({ length: 8 }, (_, i) => note(`Unrelated ${w(i)}`)),
    ];
    const plan = planNoteTopics(notes);
    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].label).toBe("#celebrities");
    expect(plan.blocks[0].merged).toEqual(["celebrity"]);
    expect(plan.blocks[0].posts).toHaveLength(8);
  });

  it("counts two posts of one link once, whatever tracking it carries", () => {
    const a = note("Big news https://example.com/news/one.html?utm_source=x", { tags: ["news"] });
    const b = note("Big news https://example.com/news/one.html", { tags: ["news"] });
    expect(planNoteTopics([a, b]).postCount).toBe(1);
  });

  describe("a news feed with sections and a front page", () => {
    const sections = ["World", "Business Day", "U.S.", "Arts"];
    const slug = (s: string) => s.toLowerCase().replace(/\W+/g, "");
    const feed: TopicEvent[] = [];
    for (const s of sections) {
      for (let i = 0; i < 6; i++) {
        const url = `https://www.nytimes.com/2026/12/10/${slug(s)}/story-${i}.html`;
        feed.push(bridged(`${s} story about the ${w(i)}`, url, s));
        // The front page re-posts the first two of each section.
        if (i < 2) feed.push(bridged(`${s} story about the ${w(i)}`, url, "Home Page"));
      }
    }

    it("leads with the front page and keeps it out of the blocks", () => {
      const plan = planNoteTopics(feed);
      expect(plan.top?.label).toBe("Home Page");
      expect(plan.blocks.map((b) => b.label).sort()).toEqual([...sections].sort());
      expect(plan.blocks.every((b) => b.source === "section")).toBe(true);
    });

    it("moves the front page to More topics when something is pinned", () => {
      const plan = planNoteTopics(feed, { hasPin: true });
      expect(plan.top).toBeNull();
      expect(plan.more.map((t) => t.label)).toContain("Home Page");
    });
  });

  it("reads a site's sections from its links when nothing else labels them", () => {
    const notes = ["tech", "sport"].flatMap((s) =>
      Array.from({ length: 5 }, (_, i) => note(`Story on ${w(i)}\nhttps://news.example.org/${s}/2026/story-${i}`)),
    );
    const plan = planNoteTopics(notes);
    expect(plan.blocks.map((b) => [b.label, b.source])).toEqual([
      ["tech", "site"],
      ["sport", "site"],
    ]);
  });
});

describe("layoutNotes", () => {
  it("shows each post once: the front page, then Latest notes, then the blocks", () => {
    const tagged = Array.from({ length: 8 }, (_, i) =>
      note(`Garden note on ${w(i)}`, { tags: ["farmstr"], ageMin: 10 + i }),
    );
    const plain = Array.from({ length: 3 }, (_, i) => note(`Plain ${i}`, { ageMin: 1 + i }));
    const replies = [reply("yes!"), reply("no!")];
    const repost = note("", { kind: 6, tags: [["e", "e".repeat(64)]], ageMin: 5 });
    const events = [...tagged, ...plain, ...replies, repost];
    const plan = planNoteTopics(events);
    const page = layoutNotes(events, plan);

    expect(page.top).toBeNull();
    expect(page.latest.map((e) => e.content)).toEqual(["Plain 0", "Plain 1", "Plain 2", "", "Garden note on apple"]);
    expect(page.latest.some((e) => e.content === "yes!")).toBe(false);
    expect(page.blocks).toHaveLength(1);
    expect(page.blocks[0].events.map((e) => e.content)).toEqual([
      "Garden note on brook",
      "Garden note on cedar",
      "Garden note on delta",
      "Garden note on ember",
    ]);
    const ids = [...page.latest, ...page.blocks.flatMap((b) => b.events)].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("drops a block whose posts are all shown above it", () => {
    const tagged = Array.from({ length: 4 }, (_, i) => note(`Only these ${i}`, { tags: ["solo"], ageMin: i }));
    const page = layoutNotes(tagged, planNoteTopics(tagged));
    expect(page.latest).toHaveLength(4);
    expect(page.blocks).toEqual([]);
  });
});
