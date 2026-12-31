// @vitest-environment jsdom
/** An article or a post begun on one device, found on another: two browsers of one writer, and one relay between them. */
import type { NostrEvent } from "nostr-tools";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { newArticle } from "@/lib/articles/article";
import { articleDraft, articleDrafts, dropArticle, keepArticle, syncRow } from "@/lib/articles/drafts";
import { dropPostDraft, keepPostDraft, postDraft, postDrafts, type PostDraft } from "@/lib/postDrafts";

const relay = vi.hoisted(() => ({
  events: [] as NostrEvent[],
  answers: true,
  takes: true,
  asked: 0,
}));
const signer = vi.hoisted(() => ({
  me: "",
  outside: false,
  silent: true,
  refuses: false,
  decrypts: 0,
  encrypts: 0,
}));

vi.mock("@/lib/relayRouting", () => ({
  outboxRelays: async () => ["wss://one.example"],
  relayHintFor: () => undefined,
}));
vi.mock("@/lib/relayRequest", async (original) => ({
  ...(await original<object>()),
  requestAllWithReach: async (asked: string[], filter: { kinds: number[]; authors: string[]; "#k": string[] }) => {
    relay.asked++;
    const events = relay.events.filter(
      (e) => filter.kinds.includes(e.kind) && filter.authors.includes(e.pubkey) && e.tags.some((t) => t[0] === "k"),
    );
    return relay.answers
      ? { events, reach: { asked, answered: asked } }
      : { events: [], reach: { asked, answered: [] } };
  },
}));
vi.mock("@/services/nostr", () => ({
  publishToRelays: async (event: NostrEvent) => {
    if (!relay.takes) return { success: false, error: "All relays failed" };
    const d = (e: NostrEvent) => e.tags.find((t) => t[0] === "d")?.[1];
    relay.events = [...relay.events.filter((e) => d(e) !== d(event)), event];
    return { success: true, accepted: 1 };
  },
}));
vi.mock("@/accounts/signing", async (original) => {
  const real = await original<typeof import("@/accounts/signing")>();
  let n = 0;
  const refuse = () => {
    if (signer.refuses) throw new Error("User rejected");
  };
  const account = () => ({
    pubkey: signer.me,
    signEvent: async (t: object) => (refuse(), { ...t, pubkey: signer.me, id: `e${++n}`.padStart(64, "0"), sig: "s" }),
    nip44: {
      encrypt: async (_: string, plain: string) => (refuse(), signer.encrypts++, `locked:${btoa(encodeURI(plain))}`),
      decrypt: async (_: string, locked: string) => (refuse(), signer.decrypts++, decodeURI(atob(locked.slice(7)))),
    },
  });
  return {
    ...real,
    activeAccount: () => (signer.me ? account() : undefined),
    hasExternalSigner: () => signer.outside,
    canSignSilently: async () => signer.silent,
  };
});

import { draftSync, syncDrafts } from "./draftSync";

const browsers: Record<string, Record<string, string>> = {};
let open = "laptop";
/** The other browser: its own storage, the same account. */
function on(browser: string) {
  browsers[open] = { ...localStorage };
  localStorage.clear();
  Object.entries(browsers[browser] ?? {}).forEach(([k, v]) => localStorage.setItem(k, v));
  open = browser;
}
const write = (id: string, body: string) => keepArticle(signer.me, { ...newArticle(id), title: "Trams", body });
const bodies = () => articleDrafts(signer.me).map((d) => d.body);
let accounts = 0;

beforeEach(() => {
  localStorage.clear();
  Object.keys(browsers).forEach((b) => delete browsers[b]);
  open = "laptop";
  Object.assign(relay, { events: [], answers: true, takes: true, asked: 0 });
  Object.assign(signer, {
    me: (++accounts).toString(16).padStart(64, "0"),
    outside: false,
    silent: true,
    refuses: false,
    decrypts: 0,
    encrypts: 0,
  });
});

describe("articles on the writer's other devices", () => {
  it("are found there, and nobody else can read them", async () => {
    write("x1", "The 28 stops here.");
    await syncDrafts(signer.me);
    const [sent] = relay.events;
    expect(sent.kind).toBe(31234);
    expect(sent.tags).toEqual(
      expect.arrayContaining([
        ["d", "x1"],
        ["k", "30023"],
      ]),
    );
    expect(Number(sent.tags.find((t) => t[0] === "expiration")?.[1])).toBeGreaterThan(Date.now() / 1000);
    expect(JSON.stringify(sent)).not.toMatch(/Trams|28 stops/);

    on("phone");
    await syncDrafts(signer.me);
    expect(bodies()).toEqual(["The 28 stops here."]);
    expect(draftSync(signer.me).state).toBe("synced");
  });

  it("follow what is written on either, and ask the signer nothing where nothing changed", async () => {
    write("x1", "One");
    await syncDrafts(signer.me);
    on("phone");
    await syncDrafts(signer.me);
    write("x1", "Two");
    await syncDrafts(signer.me);
    on("laptop");
    await syncDrafts(signer.me);
    expect(bodies()).toEqual(["Two"]);
    const [locked, opened] = [signer.encrypts, signer.decrypts];
    await syncDrafts(signer.me);
    expect([signer.encrypts, signer.decrypts]).toEqual([locked, opened]);
  });

  it("keep both versions where both were written further", async () => {
    write("x1", "One");
    await syncDrafts(signer.me);
    on("phone");
    await syncDrafts(signer.me);
    write("x1", "From the phone");
    await syncDrafts(signer.me);
    on("laptop");
    write("x1", "From the laptop");
    await syncDrafts(signer.me);
    expect(articleDraft(signer.me, "x1")?.body).toBe("From the laptop");
    expect(bodies().sort()).toEqual(["From the laptop", "From the phone"]);
    on("phone");
    await syncDrafts(signer.me);
    expect(bodies().sort()).toEqual(["From the laptop", "From the phone"]);
  });

  it("go from all of them once published or discarded on one", async () => {
    write("x1", "One");
    await syncDrafts(signer.me);
    on("phone");
    await syncDrafts(signer.me);
    dropArticle(signer.me, "x1");
    await syncDrafts(signer.me);
    expect(relay.events.map((e) => e.content)).toEqual([""]);
    expect(syncRow(signer.me).gone).toEqual([]);
    on("laptop");
    await syncDrafts(signer.me);
    expect(bodies()).toEqual([]);
  });

  it("stay here, and are not written over there, while the relays don't answer", async () => {
    write("x1", "One");
    await syncDrafts(signer.me);
    write("x1", "Two");
    relay.answers = false;
    await syncDrafts(signer.me);
    expect(relay.events).toHaveLength(1);
    expect(signer.encrypts).toBe(1);
    expect(draftSync(signer.me).state).toBe("waiting");
    relay.answers = true;
    await syncDrafts(signer.me);
    expect(draftSync(signer.me).state).toBe("synced");
    expect(signer.encrypts).toBe(2);
  });

  it("wait to be sent where no relay takes them", async () => {
    relay.takes = false;
    write("x1", "One");
    await syncDrafts(signer.me);
    expect(draftSync(signer.me).state).toBe("waiting");
    expect(syncRow(signer.me).drafts).toEqual({});
  });

  it("are synced through an outside signer only once its owner asks, and not after it says no", async () => {
    signer.outside = true;
    write("x1", "One");
    await syncDrafts(signer.me);
    expect([relay.asked, draftSync(signer.me).state]).toEqual([0, "off"]);
    await syncDrafts(signer.me, { asked: true });
    expect(relay.events).toHaveLength(1);
    write("x1", "Two");
    await syncDrafts(signer.me);
    expect(signer.encrypts).toBe(2);
    signer.refuses = true;
    write("x1", "Three");
    await syncDrafts(signer.me);
    expect(draftSync(signer.me).state).toBe("off");
    signer.refuses = false;
    await syncDrafts(signer.me);
    expect(signer.encrypts).toBe(2);
  });

  it("wait for a locked key to be unlocked, rather than ask", async () => {
    signer.silent = false;
    write("x1", "One");
    await syncDrafts(signer.me);
    expect([relay.asked, draftSync(signer.me).state]).toEqual([0, "off"]);
  });

  it("are never touched for an account no longer signed in", async () => {
    const before = signer.me;
    write("x1", "One");
    signer.me = "f".repeat(64);
    await syncDrafts(before);
    expect(relay.asked).toBe(0);
  });

  it("say which is too long to send, and send the rest", async () => {
    write("x1", "word ".repeat(14_000));
    write("x2", "Short");
    await syncDrafts(signer.me);
    expect(relay.events).toHaveLength(1);
    expect(draftSync(signer.me)).toMatchObject({ state: "synced", long: ["x1"] });
  });

  it("leave another app's drafts to it", async () => {
    write("x1", "One");
    await syncDrafts(signer.me);
    relay.events = relay.events.map((e) => ({ ...e, tags: e.tags.filter((t) => t[0] !== "client") }));
    on("phone");
    await syncDrafts(signer.me);
    expect(bodies()).toEqual([]);
  });
});

describe("posts on the writer's other devices", () => {
  const maria = { name: "Maria", pubkey: "b".repeat(64), called: "Maria Lopes", choices: [] };
  const post = (id: string, text: string, more: Partial<PostDraft> = {}) =>
    keepPostDraft(signer.me, { id, text, people: [], ...more });
  const said = () => postDrafts(signer.me).map((d) => d.text);
  const out = { id: "1".repeat(64), pubkey: "", kind: 1, tags: [], content: "One", created_at: 1, sig: "s" };

  it("are found there whole, thread and people too, and nobody else can read them", async () => {
    post("p1", "Ask @Maria about the 28.", { then: ["It stops at one."], people: [maria] });
    write("x1", "The 28 stops here.");
    await syncDrafts(signer.me);
    const sent = relay.events.find((e) => e.tags.some((t) => t[0] === "k" && t[1] === "1"))!;
    expect(sent.kind).toBe(31234);
    expect(sent.tags).toEqual(expect.arrayContaining([["d", "p1"]]));
    expect(JSON.stringify(sent)).not.toMatch(/Maria|the 28|bbbb/);

    on("phone");
    await syncDrafts(signer.me);
    expect(postDrafts(signer.me)).toMatchObject([
      { id: "p1", text: "Ask @Maria about the 28.", then: ["It stops at one."], people: [maria] },
    ]);
    expect(bodies()).toEqual(["The 28 stops here."]);
  });

  it("follow what is written on either, and are both kept where both were written further", async () => {
    post("p1", "One");
    await syncDrafts(signer.me);
    on("phone");
    await syncDrafts(signer.me);
    post("p1", "From the phone");
    await syncDrafts(signer.me);
    on("laptop");
    post("p1", "From the laptop");
    await syncDrafts(signer.me);
    expect(postDraft(signer.me, "p1")?.text).toBe("From the laptop");
    expect(said().sort()).toEqual(["From the laptop", "From the phone"]);
  });

  it("go from all of them once published, discarded or emptied on one", async () => {
    post("p1", "One");
    post("p2", "Two");
    await syncDrafts(signer.me);
    on("phone");
    await syncDrafts(signer.me);
    dropPostDraft(signer.me, "p1");
    post("p2", "");
    await syncDrafts(signer.me);
    on("laptop");
    await syncDrafts(signer.me);
    expect(said()).toEqual([]);
  });

  it("leave the other devices once some of a thread is out, so none of it is published twice", async () => {
    post("p1", "One", { then: ["Two"] });
    await syncDrafts(signer.me);
    on("phone");
    await syncDrafts(signer.me);
    on("laptop");
    post("p1", "One", { then: ["Two"], sent: { out: [out] } });
    await syncDrafts(signer.me);
    expect(relay.events.map((e) => e.content)).toEqual([""]);
    expect(postDraft(signer.me, "p1")?.sent?.out).toHaveLength(1);
    on("phone");
    await syncDrafts(signer.me);
    expect(said()).toEqual([]);
    on("laptop");
    await syncDrafts(signer.me);
    expect(postDraft(signer.me, "p1")?.sent?.out).toHaveLength(1);
  });

  it("keep how far a thread has got where the other device let it go", async () => {
    post("p1", "One", { then: ["Two"] });
    await syncDrafts(signer.me);
    on("phone");
    await syncDrafts(signer.me);
    dropPostDraft(signer.me, "p1");
    await syncDrafts(signer.me);
    on("laptop");
    post("p1", "One", { then: ["Two"], sent: { out: [out] } });
    await syncDrafts(signer.me);
    expect(postDraft(signer.me, "p1")?.sent?.out).toHaveLength(1);
  });
});
