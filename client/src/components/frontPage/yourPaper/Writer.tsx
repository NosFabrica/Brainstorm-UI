import { memo, useCallback, useEffect, useId, useMemo, useState } from "react";
import { Link } from "wouter";
import { ChevronDown, KeyRound, Loader2, Lock, RotateCcw } from "lucide-react";
import { RoutstrPrintNote, editionEstimate } from "@/components/settings/RoutstrPanel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, HouseMark, Notice, Pair, Ways, type Way } from "@/components/frontPage/yourPaper/kit";
import { PlanLimit } from "@/components/frontPage/yourPaper/PlanLimit";
import { SettingScreen, useDraft, type ScreenPlace } from "@/components/frontPage/yourPaper/SettingsList";
import { useKeyModels, type Models } from "@/hooks/useKeyModels";
import type { Saved } from "@/hooks/useScheduleEdits";
import { presetForUrl, providerName, type AgentKey } from "@/lib/agentKeys";
import { keyName, sameKey } from "@/lib/assistantKeys";
import { readModel } from "@/lib/frontPage/modelMemory";
import type { WritingEffort } from "@/lib/frontPage/observerSchedule";
import { HOUSE_NAME } from "@/lib/houseModel";
import { estimateSats, formatSats } from "@/lib/routstr";
import { cn } from "@/lib/utils";

const AI_SETTINGS = "/settings?tab=assistants&view=ai";

/** What a paper is written with. */
export interface WriterChoice {
  who: "house" | "own";
  /** The reader's key, when it is one of theirs. */
  key: AgentKey | null;
  /** A model they named here; null leaves it to what that key prints with. */
  model: string | null;
  effort: WritingEffort;
}

/** The reader's own keys, as far as they can be read. */
export type OwnKeys = "ready" | "none" | "locked" | "failed" | "loading";

const EFFORTS = [
  ["standard", "Standard"],
  ["deep", "Deep"],
] as const;

/**
 * What to name in an empty model box: a model the reader's provider is known to have, else whose
 * names to use. A model that runs on the reader's own computer is the example only where the
 * provider is one of those, or an address of the reader's own.
 */
export function whatToName(keyUrl: string): string {
  const preset = presetForUrl(keyUrl);
  if (preset?.model) return `e.g. ${preset.model}`;
  return !preset || preset.keyless ? "e.g. llama3.3" : `as ${preset.name} names it`;
}

/**
 * Who writes the paper: Brainstorm AI, on the reader's plan, or an AI of their own, billed to
 * them. Which key, which model and how hard it thinks are there for who wants them, under More
 * options. The choice is the schedule's, so every app and the Assistant print with it.
 */
export function WriterScreen({
  reader,
  who,
  ownKey,
  keys,
  ownKeys,
  onOpenKeys,
  house,
  models,
  model,
  namedFor,
  effort,
  morningsApart,
  onHouseMornings,
  saving,
  onSave,
  place,
}: {
  reader: string;
  /** Who writes it now; null while nobody can. */
  who: WriterChoice["who"] | null;
  /** The key of the reader's that prints, or would. */
  ownKey: AgentKey | null;
  keys: readonly AgentKey[];
  ownKeys: OwnKeys;
  /** Unlock the reader's keys, or ask the signer again. */
  onOpenKeys: () => void;
  /** Whether Brainstorm AI writes for this reader. */
  house: boolean;
  /** `ownKey`'s models, and the one it prints with ("" for none), while it is the writer. */
  models: Models;
  model: string;
  /** The model the schedule names for a key's endpoint; null for none. */
  namedFor: (key: AgentKey) => string | null;
  effort: WritingEffort;
  /** Brainstorm AI writes here, and the schedule still names the reader's own AI. */
  morningsApart: boolean;
  onHouseMornings: () => Promise<Saved>;
  saving: boolean;
  onSave: (choice: WriterChoice) => Promise<Saved>;
  place: ScreenPlace;
}) {
  // The draft names a key by its place in the list, never by the key.
  const heldIndex = ownKey ? keys.findIndex((k) => sameKey(k, ownKey)) : -1;
  const held = useMemo(
    () => ({ who, index: heldIndex, model: null as string | null, effort }),
    [who, heldIndex, effort],
  );
  const [draft, set] = useDraft(held);
  const [more, setMore] = useState<boolean | null>(null);
  const [apart, setApart] = useState<string | null>(null);
  const own = draft.who === "own";
  const key = keys[draft.index] ?? null;
  // The page has the list of the key it prints with; another key's is asked for here.
  const known = who === "own" && draft.index === heldIndex;
  const asked = useKeyModels(own && !known ? key : null);
  const listed = known ? models : asked;
  const standing = known ? model : key ? (namedFor(key) ?? modelFor(listed, readModel(reader, key.url))) : "";
  const shownModel = draft.model ?? standing;
  const noModel = own && !!key && listed.status === "unlisted" && !shownModel.trim();
  const changed =
    draft.who !== held.who ||
    draft.effort !== held.effort ||
    (own && (draft.index !== held.index || (draft.model !== null && draft.model.trim() !== standing)));
  // A model that has to be named is asked for in the open, and stays there while it is typed.
  useEffect(() => {
    if (noModel) setMore((was) => was ?? true);
  }, [noModel]);
  const open = more ?? noModel;
  const ids = useId();
  const routstr = (listed.status === "listed" && listed.routstr?.get(shownModel)) || null;
  const choose = useCallback((id: string) => set({ model: id }), [set]);

  const ways: Record<WriterChoice["who"], Way> = {
    house: { title: HOUSE_NAME, line: "Included in your plan, up to a limit.", icon: HouseMark },
    own: { title: "My own AI", line: ownLine(key), icon: KeyRound },
  };
  return (
    <SettingScreen
      title="Who writes it"
      place={place}
      changed={changed}
      canSave={draft.who === "house" || (own && !!key && !noModel && listed.status !== "loading")}
      saving={saving}
      onSave={() =>
        onSave({
          who: draft.who ?? "own",
          key,
          model: draft.model?.trim() || null,
          effort: draft.effort,
        })
      }
      error={apart}
    >
      {morningsApart && (
        <Notice>
          <p>Your morning papers still use your own AI.</p>
          <Button
            variant="link"
            className="h-auto p-0 text-brand-primary dark:text-brand-link"
            disabled={saving}
            onClick={() => {
              setApart(null);
              void onHouseMornings().then((outcome) => {
                if (!outcome.ok) setApart(outcome.error);
              });
            }}
            data-testid="front-page-schedule-house"
          >
            Use {HOUSE_NAME} for them too
          </Button>
        </Notice>
      )}
      <Ways
        id={`${ids}-who`}
        label="Who writes it"
        ways={ways}
        keys={house ? ["house", "own"] : ["own"]}
        value={draft.who}
        onChoose={(next) => set({ who: next, index: next === "own" && draft.index < 0 ? 0 : draft.index })}
        disabled={saving}
        testId="front-page-writer"
      />
      {draft.who === "house" && <PlanLimit />}
      {(own || !house) && !key && <NoKey keys={ownKeys} onOpen={onOpenKeys} />}
      {own && key && (
        <div className="space-y-4">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2"
            onClick={() => setMore(!open)}
            aria-expanded={open}
            aria-controls={`${ids}-more`}
          >
            More options
            <ChevronDown className={cn("ml-1 h-4 w-4 transition-transform", open && "rotate-180")} aria-hidden="true" />
          </Button>
          {open && (
            <div id={`${ids}-more`} className="space-y-5">
              {keys.length > 1 && (
                <Field label="AI key">
                  <Select
                    value={String(draft.index)}
                    disabled={saving}
                    onValueChange={(v) => set({ index: Number(v), model: null })}
                  >
                    <SelectTrigger aria-label="AI key" data-testid="front-page-key">
                      <SelectValue placeholder="AI key" />
                    </SelectTrigger>
                    <SelectContent>
                      {keys.map((k, i) => (
                        // The index, never the key, names the option.
                        <SelectItem key={i} value={String(i)}>
                          {keyName(k)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
              <Field label="Model">
                <ModelPicker
                  keyUrl={key.url}
                  models={listed}
                  model={shownModel}
                  saving={saving}
                  onChoose={choose}
                  effort={draft.effort}
                />
                {noModel && (
                  <p className="text-sm text-muted-foreground" data-testid="front-page-model-hint">
                    Name a model to print, {whatToName(key.url)}
                  </p>
                )}
              </Field>
              <Field label="Writing effort" id={`${ids}-effort`}>
                <Pair
                  labelledBy={`${ids}-effort`}
                  options={EFFORTS}
                  value={draft.effort}
                  onChoose={(next) => set({ effort: next })}
                  disabled={saving}
                  testId="front-page-effort"
                />
                <p className="text-sm text-muted-foreground" data-testid="front-page-effort-note">
                  Deep thinks for longer and costs more.
                </p>
              </Field>
            </div>
          )}
          <RoutstrPrintNote entry={key} model={routstr} effort={draft.effort} />
        </div>
      )}
    </SettingScreen>
  );
}

/** What a key prints with while nothing is named for it: what this browser last used there, else its first. */
export function modelFor(models: Models, remembered: string | null): string {
  if (models.status === "listed") return remembered && models.ids.includes(remembered) ? remembered : models.ids[0];
  return models.status === "unlisted" ? (remembered ?? "") : "";
}

function ownLine(key: AgentKey | null): string {
  if (!key) return "Billed to your own account with an AI provider.";
  const name = providerName(key.url);
  return key.key ? `Billed to your ${name} account.` : `Uses ${name}, with no key.`;
}

/** The reader's own AI, chosen with no key of theirs to use: the one thing that gets them one. */
function NoKey({ keys, onOpen }: { keys: OwnKeys; onOpen: () => void }) {
  if (keys === "loading") return null;
  if (keys === "locked" || keys === "failed") {
    return (
      <div className="space-y-2">
        <p className="text-sm text-foreground">
          {keys === "locked" ? "Your AI key is locked." : "Your AI key didn't open."}
        </p>
        <Button size="sm" variant="outline" onClick={onOpen}>
          {keys === "locked" ? <Lock /> : <RotateCcw />} {keys === "locked" ? "Unlock your AI key" : "Try again"}
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-sm text-foreground">You haven't added an AI key yet.</p>
      <Button asChild size="sm" variant="outline">
        <Link href={AI_SETTINGS}>Add your AI key</Link>
      </Button>
    </div>
  );
}

/**
 * The model list. Memoized, with its items worked out once per list, model and effort: a
 * Routstr node lists hundreds, each priced, and the page re-renders on every streamed chunk.
 */
const ModelPicker = memo(function ModelPicker({
  keyUrl,
  models,
  model,
  saving,
  onChoose,
  effort,
}: {
  keyUrl: string;
  models: Models;
  model: string;
  /** The writing effort the sats estimate is for. */
  effort: WritingEffort;
  saving: boolean;
  onChoose: (id: string) => void;
}) {
  const items = useMemo(() => {
    if (models.status !== "listed") return null;
    // One estimate for the effort, then each model's price over it.
    const tokens = editionEstimate(effort);
    // The schedule's model, when the endpoint's list doesn't name it: still the reader's choice.
    return (model && !models.ids.includes(model) ? [model, ...models.ids] : models.ids).map((id) => {
      const sats = models.routstr ? estimateSats(models.routstr.get(id), tokens) : null;
      return (
        <SelectItem key={id} value={id}>
          {id}
          {sats !== null && (
            <span className="ml-2 text-xs text-muted-foreground" data-testid="front-page-model-sats">
              ≈ {formatSats(sats)}
            </span>
          )}
        </SelectItem>
      );
    });
  }, [models, model, effort]);
  if (models.status === "loading") {
    return (
      <div className="flex h-10 items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Asking {providerName(keyUrl)}…
      </div>
    );
  }
  if (models.status === "unlisted") {
    return (
      <Input
        value={model}
        readOnly={saving}
        onChange={(e) => onChoose(e.target.value)}
        placeholder={`Model id on ${providerName(keyUrl)}`}
        aria-label="Model"
        autoComplete="off"
        data-testid="front-page-model-input"
      />
    );
  }
  return (
    <Select value={model} onValueChange={onChoose} disabled={saving}>
      <SelectTrigger aria-label="Model" data-testid="front-page-model">
        <SelectValue placeholder="Model" />
      </SelectTrigger>
      <SelectContent className="max-h-72">{items}</SelectContent>
    </Select>
  );
});
