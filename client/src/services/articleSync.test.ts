// @vitest-environment jsdom
/** An article begun on one device, found on another: two browsers of one writer, and one relay between them. */
import type { NostrEvent } from "nostr-tools";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { newArticle } from "@/lib/articles/article";
import { articleDraft, articleDrafts, dropArticle, keepArticle, syncRow } from "@/lib/articles/drafts";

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

import { articleSync, syncArticles } from "./articleSync";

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
    await syncArticles(signer.me);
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
    await syncArticles(signer.me);
    expect(bodies()).toEqual(["The 28 stops here."]);
    expect(articleSync(signer.me).state).toBe("synced");
  });

  it("follow what is written on either, and ask the signer nothing where nothing changed", async () => {
    write("x1", "One");
    await syncArticles(signer.me);
    on("phone");
    await syncArticles(signer.me);
    write("x1", "Two");
    await syncArticles(signer.me);
    on("laptop");
    await syncArticles(signer.me);
    expect(bodies()).toEqual(["Two"]);
    const [locked, opened] = [signer.encrypts, signer.decrypts];
    await syncArticles(signer.me);
    expect([signer.encrypts, signer.decrypts]).toEqual([locked, opened]);
  });

  it("keep both versions where both were written further", async () => {
    write("x1", "One");
    await syncArticles(signer.me);
    on("phone");
    await syncArticles(signer.me);
    write("x1", "From the phone");
    await syncArticles(signer.me);
    on("laptop");
    write("x1", "From the laptop");
    await syncArticles(signer.me);
    expect(articleDraft(signer.me, "x1")?.body).toBe("From the laptop");
    expect(bodies().sort()).toEqual(["From the laptop", "From the phone"]);
    on("phone");
    await syncArticles(signer.me);
    expect(bodies().sort()).toEqual(["From the laptop", "From the phone"]);
  });

  it("go from all of them once published or discarded on one", async () => {
    write("x1", "One");
    await syncArticles(signer.me);
    on("phone");
    await syncArticles(signer.me);
    dropArticle(signer.me, "x1");
    await syncArticles(signer.me);
    expect(relay.events.map((e) => e.content)).toEqual([""]);
    expect(syncRow(signer.me).gone).toEqual([]);
    on("laptop");
    await syncArticles(signer.me);
    expect(bodies()).toEqual([]);
  });

  it("stay here, and are not written over there, while the relays don't answer", async () => {
    write("x1", "One");
    await syncArticles(signer.me);
    write("x1", "Two");
    relay.answers = false;
    await syncArticles(signer.me);
    expect(relay.events).toHaveLength(1);
    expect(signer.encrypts).toBe(1);
    expect(articleSync(signer.me).state).toBe("waiting");
    relay.answers = true;
    await syncArticles(signer.me);
    expect(articleSync(signer.me).state).toBe("synced");
    expect(signer.encrypts).toBe(2);
  });

  it("wait to be sent where no relay takes them", async () => {
    relay.takes = false;
    write("x1", "One");
    await syncArticles(signer.me);
    expect(articleSync(signer.me).state).toBe("waiting");
    expect(syncRow(signer.me).drafts).toEqual({});
  });

  it("are synced through an outside signer only once its owner asks, and not after it says no", async () => {
    signer.outside = true;
    write("x1", "One");
    await syncArticles(signer.me);
    expect([relay.asked, articleSync(signer.me).state]).toEqual([0, "off"]);
    await syncArticles(signer.me, { asked: true });
    expect(relay.events).toHaveLength(1);
    write("x1", "Two");
    await syncArticles(signer.me);
    expect(signer.encrypts).toBe(2);
    signer.refuses = true;
    write("x1", "Three");
    await syncArticles(signer.me);
    expect(articleSync(signer.me).state).toBe("off");
    signer.refuses = false;
    await syncArticles(signer.me);
    expect(signer.encrypts).toBe(2);
  });

  it("wait for a locked key to be unlocked, rather than ask", async () => {
    signer.silent = false;
    write("x1", "One");
    await syncArticles(signer.me);
    expect([relay.asked, articleSync(signer.me).state]).toEqual([0, "off"]);
  });

  it("are never touched for an account no longer signed in", async () => {
    const before = signer.me;
    write("x1", "One");
    signer.me = "f".repeat(64);
    await syncArticles(before);
    expect(relay.asked).toBe(0);
  });

  it("say which is too long to send, and send the rest", async () => {
    write("x1", "word ".repeat(14_000));
    write("x2", "Short");
    await syncArticles(signer.me);
    expect(relay.events).toHaveLength(1);
    expect(articleSync(signer.me)).toMatchObject({ state: "synced", long: ["x1"] });
  });

  it("leave another app's drafts to it", async () => {
    write("x1", "One");
    await syncArticles(signer.me);
    relay.events = relay.events.map((e) => ({ ...e, tags: e.tags.filter((t) => t[0] !== "client") }));
    on("phone");
    await syncArticles(signer.me);
    expect(bodies()).toEqual([]);
  });
});
