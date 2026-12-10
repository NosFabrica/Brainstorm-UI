import { useEffect, useId, useState } from "react";
import { Globe, Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ListField } from "@/components/frontPage/ListField";
import { MASTHEAD } from "@/lib/frontPage/edition";
import { Switch } from "@/components/ui/switch";
import { NAME_MAX, oneLine } from "@/lib/frontPage/readerSettings";

/** The sections this form lets the reader keep out of the paper they publish. */
export type OwnSection = "teams" | "topics";

export interface PaperExtras {
  /** The reader's own name for the paper; blank for the standing one. */
  name: string;
  teams: string[];
  topics: string[];
  /** Which of the two the reader keeps out of the paper they publish; listed teams first. */
  keptPrivate: OwnSection[];
}

const OWN: readonly OwnSection[] = ["teams", "topics"];

/**
 * Whether a section goes into the paper the reader publishes, beside its heading: the
 * choice, and what it means said in two words. Part of the draft, saved with the rest.
 */
function Shown({
  section,
  shown,
  disabled,
  onChange,
}: {
  section: OwnSection;
  shown: boolean;
  disabled: boolean;
  onChange: (shown: boolean) => void;
}) {
  const Icon = shown ? Globe : Lock;
  return (
    <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span data-testid={`front-page-yours-${section}-shown`}>{shown ? "Published" : "Private"}</span>
      <Switch
        className="origin-right scale-75"
        checked={shown}
        onCheckedChange={onChange}
        disabled={disabled}
        aria-label={`Show your ${section} in the paper you publish`}
      />
    </label>
  );
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * What makes the paper the reader's own, in the Your paper panel: its name, the teams they
 * follow, what they love reading about (lib/frontPage/readerSettings). The three are edited
 * as one draft and saved together, so a few changes are one signature. A paper printed here
 * uses them (services/printJob); the Assistant's print and Amethyst's don't read them yet,
 * and the section says so.
 *
 * `schedule`: as `Where` has it. The draft starts from what the schedule holds and starts
 * again whenever that changes (a save landing, or another device's edit).
 */
export function MakeItYours({
  name,
  teams,
  topics,
  keptPrivate,
  schedule,
  saving,
  error,
  onSave,
  onUnlock,
}: {
  name: string;
  teams: readonly string[];
  topics: readonly string[];
  /** Which of teams and topics the schedule keeps out of the published paper. */
  keptPrivate: readonly OwnSection[];
  schedule: "readable" | "locked" | "unknown";
  saving: boolean;
  error: string | null;
  onSave: (next: PaperExtras) => void;
  /** Open a locked schedule from here, as the Delivery card's Unlock does. */
  onUnlock?: () => void;
}) {
  const [draft, setDraft] = useState<PaperExtras>({
    name,
    teams: [...teams],
    topics: [...topics],
    keptPrivate: [...keptPrivate],
  });
  const held = JSON.stringify([name, teams, topics, keptPrivate]);
  useEffect(() => {
    const [n, t, o, k] = JSON.parse(held) as [string, string[], string[], OwnSection[]];
    setDraft({ name: n, teams: t, topics: o, keptPrivate: k });
  }, [held]);
  const show = (section: OwnSection, shown: boolean) =>
    setDraft((d) => ({
      ...d,
      keptPrivate: OWN.filter((s) => (s === section ? !shown : d.keptPrivate.includes(s))),
    }));
  const nameId = useId();

  if (schedule !== "readable") {
    return schedule === "locked" ? (
      <div className="space-y-2" data-testid="front-page-yours-locked">
        <p className="text-sm text-muted-foreground">
          Your paper's name, teams and topics are locked with your schedule.
        </p>
        {onUnlock && (
          <Button
            size="sm"
            variant="secondary"
            onClick={onUnlock}
            aria-label="Unlock to edit your paper's name, teams and topics"
          >
            <Lock /> Unlock to edit
          </Button>
        )}
      </div>
    ) : (
      <p className="text-sm text-muted-foreground" data-testid="front-page-yours-unknown">
        Your paper's name, teams and topics show here once your schedule has been read.
      </p>
    );
  }

  const next: PaperExtras = { ...draft, name: oneLine(draft.name, NAME_MAX) };
  const changed =
    next.name !== name ||
    !same(next.teams, teams) ||
    !same(next.topics, topics) ||
    !same(next.keptPrivate, keptPrivate);
  return (
    <div className="space-y-4" data-testid="front-page-yours">
      <div className="space-y-1.5">
        <label htmlFor={nameId} className="text-xs font-medium text-muted-foreground">
          Paper's name
        </label>
        <Input
          id={nameId}
          value={draft.name}
          maxLength={NAME_MAX}
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          placeholder={MASTHEAD}
          autoComplete="off"
          disabled={saving}
          className="h-9"
        />
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-muted-foreground">Teams you follow</span>
          <Shown
            section="teams"
            shown={!draft.keptPrivate.includes("teams")}
            disabled={saving}
            onChange={(on) => show("teams", on)}
          />
        </div>
        <ListField
          label="Teams"
          items={draft.teams}
          onChange={(list) => setDraft((d) => ({ ...d, teams: list }))}
          placeholder="A team you follow"
          disabled={saving}
        />
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-muted-foreground">What you love reading about</span>
          <Shown
            section="topics"
            shown={!draft.keptPrivate.includes("topics")}
            disabled={saving}
            onChange={(on) => show("topics", on)}
          />
        </div>
        <ListField
          label="Topics"
          items={draft.topics}
          onChange={(list) => setDraft((d) => ({ ...d, topics: list }))}
          placeholder="A topic"
          disabled={saving}
        />
      </div>
      <div className="flex items-center gap-3">
        <Button size="sm" onClick={() => onSave(next)} disabled={saving || !changed}>
          Save
        </Button>
        {saving && (
          <span
            className="flex items-center gap-1.5 text-xs text-muted-foreground"
            data-testid="front-page-yours-saving"
          >
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> Saving for your other apps…
          </span>
        )}
      </div>
      {!saving && error && (
        <p className="text-xs text-amber-700 dark:text-amber-400" role="alert">
          Not saved: {error}
        </p>
      )}
      <p className="text-xs text-muted-foreground" data-testid="front-page-yours-note">
        Papers you print here use these: your name on the paper, and what the people you trust said about your topics
        and teams. A private section is left out of the paper you publish, from the next one, and is read on this device
        only. Your Assistant and Amethyst don't use these yet.
      </p>
    </div>
  );
}
