/** What the chat knows of the page it is opened over, and how it reads it (./screen). */
import { describe, expect, it, vi } from "vitest";
import { assistantTurn, type ModelReply, type ModelRequest, type TurnDeps } from "@/lib/assistant";
import { screenLabel, type ReadScreen, type ScreenRead } from "./screen";

const note = (id: string, content: string, kind = 1, tags: string[][] = []) => ({
  id: id.padEnd(64, "0"),
  pubkey: "a".repeat(64),
  kind,
  created_at: 1_760_000_000,
  content,
  tags,
  sig: "s",
});
const POST: ReadScreen = { kind: "post", on: { event: note("1a2b3c4d", "The 28 tram is late again."), author: "Ana" } };
const ARTICLE: ReadScreen = {
  kind: "post",
  on: { event: note("aa11bb22", "Trams. ".repeat(900), 30023, [["d", "t"], ["title", "A tram's day"]]), author: "Bo" }, // prettier-ignore
};

const says = (text: string): ModelReply => ({ text, toolCalls: [] });
const reads: ModelReply = { text: null, toolCalls: [{ id: "c1", name: "read_screen", input: {} }] };

async function turn(on: ReadScreen | undefined, read: Partial<ScreenRead> | Error, ...replies: ModelReply[]) {
  const asked: ModelRequest[] = [];
  const deps: TurnDeps<{ id: string; tags: string[][] }> = {
    model: async (request) => {
      asked.push(request);
      return replies[asked.length - 1] ?? says("Done.");
    },
    lists: [],
    posting: true,
    tail: () => "t",
    ...(on && {
      screen: {
        on,
        read: vi.fn(async () => {
          if (read instanceof Error) throw read;
          return { found: [], total: 0, ...read };
        }),
      },
    }),
  };
  const result = await assistantTurn([], "summarize this", deps);
  const answers = result.messages.flatMap((m) => (m.role === "tool" ? [m.output as Record<string, unknown>] : []));
  return { asked, answers };
}

describe("what is on the person's screen", () => {
  it("is told to the model by what it is, whose, and the id it is answered by", async () => {
    const { asked } = await turn(POST, {});
    const told = asked[0].system.split("\n\n").find((said) => said.startsWith("On their screen"));
    expect(told).toContain("Ana's post");
    expect(told).toContain("1a2b3c4d");
    expect(told).toContain("The 28 tram is late again.");
    expect(asked[0].tools.map((t) => t.name)).toContain("read_screen");
  });

  it("of a long article tells only the start: the whole is read when it is asked about", async () => {
    const { asked } = await turn(ARTICLE, {});
    expect(asked[0].system).toContain("A tram's day");
    expect(asked[0].system).not.toContain("Trams. ".repeat(200));
  });

  it("is said nothing of, and nothing is offered to read it with, where there is nothing", async () => {
    const { asked } = await turn(undefined, {});
    expect(asked[0].system).not.toMatch(/on their screen/i);
    expect(asked[0].tools.map((t) => t.name)).not.toContain("read_screen");
  });

  it("names a person by the key their posts are found by, and a search by its words and tab", async () => {
    const person = await turn({ kind: "person", pubkey: "a".repeat(64), name: "Ana" }, {});
    expect(person.asked[0].system).toMatch(/Ana's profile.*npub1/s);
    const search = await turn({ kind: "search", query: "night trams", tab: "notes" }, {});
    expect(search.asked[0].system).toMatch(/night trams.*notes/s);
  });

  it("reads a conversation: what it answers, its words, and the replies, each with an id to answer it by", async () => {
    const { answers } = await turn(
      POST,
      {
        above: [{ event: note("99", "Who took the tram?"), author: "Cy" }],
        found: [{ event: note("5e", "Same here.", 1, [["e", "1a2b3c4d".padEnd(64, "0")]]), author: "Bo" }],
        total: 41,
      },
      reads,
      says("Two people."),
    );
    expect(answers[0]).toMatchObject({
      status: "read",
      screen: "Ana's post",
      text: "The 28 tram is late again.",
      answers: [{ author: "Cy", text: "Who took the tram?" }],
      replies: [{ id: "5e000000", author: "Bo", text: "Same here." }],
      of: 41,
    });
  });

  it("says which reply another answers, where it is not the post itself", async () => {
    const { answers } = await turn(
      POST,
      {
        found: [
          { event: note("5e", "Same here."), author: "Bo" },
          { event: note("6f", "No, it was on time.", 1, [["e", "5e".padEnd(64, "0"), "", "reply"]]), author: "Cy" },
        ],
        total: 2,
      },
      reads,
    );
    expect(answers[0].replies).toMatchObject([{ id: "5e000000" }, { id: "6f000000", to: "5e000000" }]);
  });

  it("reads an article whole", async () => {
    const { answers } = await turn(ARTICLE, {}, reads);
    expect(answers[0].text).toBe("Trams. ".repeat(900).trim());
  });

  it("reads what a list holds by name", async () => {
    const { answers } = await turn({ kind: "list", name: "Books" }, { names: ["Dune", "Emma"], total: 2 }, reads);
    expect(answers[0]).toMatchObject({ screen: "Books", holds: ["Dune", "Emma"], of: 2 });
  });

  it("that can't be read ends in words, not in a failure", async () => {
    const { answers } = await turn(POST, new Error("relays"), reads);
    expect(answers[0]).toMatchObject({ status: "unread" });
  });
});

describe("what it is called to the person", () => {
  it("is whose it is and what it is", () => {
    expect(screenLabel(POST)).toBe("Ana's post");
    expect(screenLabel(ARTICLE)).toBe("Bo's article");
    expect(
      screenLabel({
        kind: "post",
        on: { event: note("7", "Yes", 1, [["e", "8".repeat(64), "", "root"]]), author: "Cy" },
      }),
    ).toBe("Cy's reply");
    expect(screenLabel({ kind: "topic", tag: "trams" })).toBe("#trams");
    expect(screenLabel({ kind: "search", query: "night trams", tab: "notes" })).toBe("Results for “night trams”");
    expect(screenLabel({ kind: "person", pubkey: "a".repeat(64), name: "Ana" })).toBe("Ana's profile");
  });
});
