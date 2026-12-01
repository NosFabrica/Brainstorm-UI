/**
 * Adding to a list by asking, on the list's own page: the reader says what to
 * add, a model they bring drafts it (lib/addAgent), the item's own page shows
 * what it would be (ADR 0007), and the reader publishes it, signed by them as
 * List Management's form signs one (services/lists).
 *
 * Nothing is signed or sent to a relay until Publish is pressed. The model's
 * key lives in this component's state: it isn't stored, published or logged,
 * and leaves the page only for the provider it belongs to (services/addModel).
 *
 * An admin's for now, on the lists made ready for it: one whose things can be
 * looked up before they're listed. Among tier three because it names them.
 */
import { Suspense, useMemo, useState } from "react";
import { Link } from "wouter";
import type { NostrEvent } from "nostr-tools";
import { Loader2, Sparkles } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionHeader } from "@/components/ui/section-header";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BYLINE_FIELD, HANDLE_FIELD, githubHandleOf } from "@/components/items/githubAccount";
import { addByAskingDemo } from "@/components/items/listAddOn";
import { ItemFieldInputs } from "@/components/lists/ItemFieldInputs";
import { tierThreeFor } from "@/components/items/itemViews";
import { conceptViewOf, dictionaryRelays, type ConceptViewKey } from "@/config/dictionary";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { isReady, useResolvedItemView } from "@/hooks/useItemView";
import { useListDefinitions } from "@/hooks/useListDefinitions";
import { addTurn, type AddDeps, type AgentMessage } from "@/lib/addAgent";
import type { HeaderEvent, ResolvedConcept } from "@/lib/conceptResolution";
import { coordinateOf } from "@/lib/dlistFields";
import { draftItem, listBrief, type ItemDraft } from "@/lib/itemDraft";
import { randomTail, type ItemValues } from "@/lib/listItem";
import { eventPath } from "@/lib/shareId";
import { chatCompletionsModel } from "@/services/addModel";
import { loadConceptItems, type DictionaryItem } from "@/services/dictionary";
import { fetchGitHubAccount, githubAccountExists } from "@/services/github";
import { publishListEvent } from "@/services/lists";

/** How a list made ready for this reads what's written for it, and what it can find out before a thing is listed. */
type Ready = Required<Pick<AddDeps<DictionaryItem>, "verify" | "tidy">>;

const READY: Partial<Record<ConceptViewKey, Ready>> = {
  "github-account": {
    tidy: (values) =>
      values[HANDLE_FIELD] ? { ...values, [HANDLE_FIELD]: githubHandleOf(values[HANDLE_FIELD]) } : values,
    verify: async (values) => {
      const handle = values[HANDLE_FIELD]?.trim() ?? "";
      // GitHub not answering is not GitHub saying no: the item's page will show what it finds.
      if ((await githubAccountExists(handle)) === false)
        return { ok: false, why: `GitHub has no account named ${handle}.` };
      // Accounts on the list are described by the name GitHub has for them, where it has one.
      const name = (await fetchGitHubAccount(handle))?.name?.trim();
      return name ? { ok: true, suggests: { [BYLINE_FIELD]: name } } : { ok: true };
    },
  },
};

const PROVIDERS = [
  { id: "openrouter", name: "OpenRouter", url: "https://openrouter.ai/api/v1" },
  { id: "anthropic", name: "Anthropic", url: "https://api.anthropic.com/v1" },
  { id: "openai", name: "OpenAI", url: "https://api.openai.com/v1" },
] as const;
type ProviderId = (typeof PROVIDERS)[number]["id"];

/** Which provider and model the reader last used here: a convenience this browser keeps. The key is never kept. */
const REMEMBERED = "brainstorm_add_by_asking_model";

function remembered(): { provider: ProviderId; model: string } {
  try {
    const kept = JSON.parse(localStorage.getItem(REMEMBERED) ?? "null") as {
      provider?: unknown;
      model?: unknown;
    } | null;
    const provider = PROVIDERS.find((p) => p.id === kept?.provider)?.id ?? "openrouter";
    return { provider, model: typeof kept?.model === "string" ? kept.model : "" };
  } catch {
    return { provider: "openrouter", model: "" };
  }
}

function remember(provider: ProviderId, model: string) {
  try {
    localStorage.setItem(REMEMBERED, JSON.stringify({ provider, model }));
  } catch {
    // A browser that keeps nothing asks again next time.
  }
}

/**
 * A development build keeps the key for the life of the tab (sessionStorage), so a reload or an
 * edit to this file doesn't ask for it again. No other build keeps it anywhere.
 */
const DEV_KEY = "brainstorm_add_by_asking_dev_key";

function keptKey(): string {
  if (!import.meta.env.DEV) return "";
  try {
    return sessionStorage.getItem(DEV_KEY) ?? "";
  } catch {
    return "";
  }
}

function keepKey(key: string) {
  if (!import.meta.env.DEV) return;
  try {
    if (key) sessionStorage.setItem(DEV_KEY, key);
    else sessionStorage.removeItem(DEV_KEY);
  } catch {
    // A browser that keeps nothing asks again after a reload.
  }
}

/** A draft held in the panel: what the model drafted, or what it became when changed by hand. */
interface Draft {
  /** Which thing it is, for telling drafts apart. */
  key: string;
  values: ItemValues;
  /** What its address was made with: written again by hand, it keeps the same one. */
  tail: string;
  draft: ItemDraft;
}

const keyOf = (names: string | null, tail: string) => names?.toLowerCase() ?? tail;

interface Line {
  who: "you" | "model";
  text: string;
}

export function AddByAsking({ header }: { header: HeaderEvent }) {
  const me = useActiveAccountDisplay();
  const view = conceptViewOf(coordinateOf(header));
  const ready = view ? READY[view] : undefined;
  if ((me?.isAdmin !== true && !addByAskingDemo()) || !ready) return null;
  return <Panel header={header} me={me?.pubkey ?? "0".repeat(64)} list={ready} />;
}

function Panel({ header, me, list: readyList }: { header: HeaderEvent; me: string; list: Ready }) {
  const { definitions, governing } = useListDefinitions(header as NostrEvent);
  const resolved = (definitions.find((d) => d.source === governing) ?? definitions[0]).resolved;
  const list = resolved.governing;
  // Every definition held for the list: an item may carry a field any of them declares (lib/itemDraft).
  const known = useMemo(() => definitions.map((d) => d.resolved.governing), [definitions]);
  // What an item of the list may carry, and the field that says which thing it is.
  const brief = useMemo(() => listBrief(header, { governing: list, known }), [header, list, known]);
  const identifies = brief?.identifies ?? null;
  // A draft's fields are changed by hand here; which thing it is, is asked for again.
  const editable = useMemo(() => (brief?.fields ?? []).filter((f) => f.name !== identifies), [brief, identifies]);

  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState<ProviderId>(() => remembered().provider);
  const [model, setModel] = useState(() => remembered().model);
  const [key, setKey] = useState(keptKey);
  const [said, setSaid] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  // Drafts outlive the turn that made them: asking about something else doesn't throw one away.
  const [drafts, setDrafts] = useState<Draft[]>([]);
  // The things the last turn found on the list already.
  const [listed, setListed] = useState<DictionaryItem[]>([]);
  // What was changed by hand since the model last heard, to tell it with the next thing said.
  const [edits, setEdits] = useState<Record<string, ItemValues>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState<string | null>(null);
  const [added, setAdded] = useState<NostrEvent[]>([]);

  const ready = !!model.trim() && !!key.trim();

  const send = async () => {
    const text = said.trim();
    if (!text || !ready || busy) return;
    setBusy(true);
    setError(null);
    setSaid("");
    setLines((l) => [...l, { who: "you", text }]);
    remember(provider, model.trim());
    try {
      const url = PROVIDERS.find((p) => p.id === provider)!.url;
      // The model hears of edits made by hand with the next thing said, so it doesn't draft over them.
      const changed = Object.entries(edits);
      const heard = changed.length
        ? `${text}\n\n[Since your last message the person changed these drafts by hand: ${JSON.stringify(Object.fromEntries(changed))}. Keep their changes unless they ask for others.]`
        : text;
      setEdits({});
      const turn = await addTurn(messages, heard, {
        model: chatCompletionsModel({ url, key: key.trim(), model: model.trim() }),
        opened: header,
        governing: list,
        known,
        items: () => loadConceptItems([coordinateOf(header) ?? header.id]),
        verify: readyList.verify,
        tidy: readyList.tidy,
        tail: randomTail,
      });
      setMessages(turn.messages);
      setListed(turn.outcomes.flatMap((o) => (o.kind === "listed" ? o.items : [])));
      const made = turn.outcomes.flatMap((o): Draft[] =>
        o.kind === "draft" ? [{ key: keyOf(o.names, o.tail), values: o.values, tail: o.tail, draft: o.draft }] : [],
      );
      // A thing drafted again takes its earlier draft's place; a new one joins the others.
      setDrafts((held) => [...held.filter((d) => !made.some((m) => m.key === d.key)), ...made]);
      setLines((l) => [...l, { who: "model", text: turn.reply }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const publish = async (draft: Draft) => {
    if (!draft.draft.item || publishing) return;
    setPublishing(draft.key);
    setError(null);
    try {
      const event = await publishListEvent(draft.draft.item);
      setAdded((a) => [...a, event]);
      setDrafts((held) => held.filter((d) => d.key !== draft.key));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPublishing(null);
    }
  };

  const discard = (draft: Draft) => setDrafts((held) => held.filter((d) => d.key !== draft.key));

  // A field changed by hand: the same draft, written again by the list's rules, at the same address.
  const edit = (draft: Draft, field: string, value: string) => {
    const values = { ...draft.values, [field]: value };
    const written = draftItem(header, values, { tail: draft.tail, governing: list, known });
    setDrafts((held) => held.map((d) => (d.key === draft.key ? { ...d, values, draft: written } : d)));
    setEdits((e) => ({ ...e, [(identifies && values[identifies]) || draft.key]: values }));
  };

  if (!open) {
    return (
      <div data-testid="add-by-asking">
        <Button variant="outline" onClick={() => setOpen(true)} data-testid="add-by-asking-open">
          <Sparkles className="mr-1 h-4 w-4" /> Add to {list.plural} by asking
        </Button>
      </div>
    );
  }

  return (
    <section className="space-y-4 rounded-2xl border border-border p-4 sm:p-5" data-testid="add-by-asking">
      <SectionHeader kicker={`Add to ${list.plural} by asking`} />

      <div className="space-y-2">
        <Label>Your AI model</Label>
        <Tabs value={provider} onValueChange={(v) => setProvider(v as ProviderId)}>
          <TabsList className="flex-wrap">
            {PROVIDERS.map((p) => (
              <TabsTrigger key={p.id} value={p.id} data-testid={`add-by-asking-provider-${p.id}`}>
                {p.name}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="grid gap-2 sm:grid-cols-2">
          <Input
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="Model, as your provider names it"
            aria-label="Model"
            autoComplete="off"
            data-testid="add-by-asking-model"
          />
          <Input
            type="password"
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
              keepKey(e.target.value.trim());
            }}
            placeholder="Your API key"
            aria-label="API key"
            autoComplete="off"
            data-testid="add-by-asking-key"
          />
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {import.meta.env.DEV
            ? "Development build: your key is kept in this tab until you close it, and goes only to your provider."
            : "Your key stays in this tab and goes only to your provider. It isn't saved: reload and it's gone."}
        </p>
      </div>

      {lines.length > 0 && (
        <ul className="space-y-2 text-sm" data-testid="add-by-asking-lines">
          {lines.map((line, i) => (
            <li
              key={i}
              className={
                line.who === "you"
                  ? "ml-auto w-fit max-w-[85%] rounded-2xl bg-brand-primary/10 px-3 py-2 text-slate-900 dark:text-slate-100"
                  : "w-fit max-w-[85%] rounded-2xl bg-slate-100 px-3 py-2 text-slate-900 dark:bg-slate-800 dark:text-slate-100"
              }
            >
              {line.text}
            </li>
          ))}
          {busy && (
            <li
              className="flex w-fit items-center gap-2 rounded-2xl bg-slate-100 px-3 py-2 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
              data-testid="add-by-asking-working"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking the list and drafting…
            </li>
          )}
        </ul>
      )}

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <Input
          value={said}
          onChange={(e) => setSaid(e.target.value)}
          placeholder={`Say what to add: "add octocat, GitHub's mascot"`}
          aria-label="What to add"
          data-testid="add-by-asking-input"
        />
        <Button type="submit" disabled={!ready || busy || !said.trim()} data-testid="add-by-asking-send">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send"}
        </Button>
      </form>

      {error && (
        <Alert variant="destructive" data-testid="add-by-asking-error">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {listed.length > 0 && (
        <div className="space-y-1 text-sm" data-testid="add-by-asking-listed">
          <p className="text-slate-700 dark:text-slate-300">Already on the list. Open it to vouch for it:</p>
          {listed.map((item) => (
            <Link
              key={item.id}
              href={eventPath(item as NostrEvent, dictionaryRelays())}
              className="block text-brand-link hover:underline"
            >
              {item.tags.find((t) => t[0] === identifies)?.[1] ?? item.tags.find((t) => t[0] === "d")?.[1]}
            </Link>
          ))}
        </div>
      )}

      {drafts.map((draft) => {
        const item = draft.draft.item;
        const blocking = draft.draft.problems.filter((p) => p.blocking);
        return (
          <div
            key={draft.key}
            className="space-y-3 border-t border-border pt-4 first:border-t-0 first:pt-0"
            data-testid="add-by-asking-draft"
          >
            <SectionHeader kicker="How it will look" />
            {item && <DraftPage tags={item.tags} me={me} resolved={resolved} />}
            {editable.length > 0 && (
              <ItemFieldInputs
                fields={editable}
                values={draft.values}
                onChange={(field, value) => edit(draft, field, value)}
                testId="add-by-asking-field"
              />
            )}
            {blocking.length > 0 && (
              <Alert data-testid="add-by-asking-problems">
                <AlertDescription>{blocking.map((p) => p.message).join(" ")}</AlertDescription>
              </Alert>
            )}
            {item && (
              <div className="space-y-1.5">
                <Label>What it publishes</Label>
                <div className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-slate-50 p-2.5 dark:bg-slate-900">
                  {item.tags.map((t, i) => (
                    <code
                      key={i}
                      className="min-w-0 break-all rounded-md border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:text-slate-300"
                    >
                      {JSON.stringify(t)}
                    </code>
                  ))}
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                onClick={() => void publish(draft)}
                disabled={!item || publishing !== null}
                data-testid="add-by-asking-publish"
              >
                {publishing === draft.key ? (
                  <>
                    <Loader2 className="mr-1 h-4 w-4 animate-spin" /> Publishing…
                  </>
                ) : (
                  `Publish to ${list.plural}`
                )}
              </Button>
              <Button
                variant="ghost"
                onClick={() => discard(draft)}
                disabled={publishing !== null}
                data-testid="add-by-asking-discard"
              >
                Discard
              </Button>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Nothing is published until you press Publish. It's signed by you.
              </p>
            </div>
          </div>
        );
      })}

      {added.map((event) => (
        <Link
          key={event.id}
          href={eventPath(event, dictionaryRelays())}
          className="block text-sm text-brand-link hover:underline"
          data-testid="add-by-asking-added"
        >
          Added — see its page
        </Link>
      ))}
    </section>
  );
}

/**
 * The drafted item as its own page would draw it: shown, not used. Nothing
 * on it can be pressed.
 */
function DraftPage({ tags, me, resolved }: { tags: string[][]; me: string; resolved: ResolvedConcept }) {
  // A draft has no id. Its stand-in is random: reactions exist to all-zero and other tidy ids, and
  // the page would show them as people vouching for this.
  const event = useMemo(
    () => ({
      id: randomTail().repeat(8),
      pubkey: me,
      kind: 39999,
      created_at: Math.floor(Date.now() / 1000),
      content: "",
      tags,
    }),
    [tags, me],
  );
  const view = useResolvedItemView(event, resolved);
  const Page = isReady(view) ? tierThreeFor(event, view) : null;
  if (!isReady(view) || !Page) return null;
  return (
    <div
      ref={(el) => el?.setAttribute("inert", "")}
      className="pointer-events-none select-none rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5"
      data-testid="add-by-asking-preview"
    >
      <Suspense fallback={<Loader2 className="h-4 w-4 animate-spin text-slate-400" />}>
        <Page event={event} view={view} />
      </Suspense>
    </div>
  );
}
