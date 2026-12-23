import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { LOOK_NAMES, LookPicker } from "@/components/frontPage/LookPicker";
import { Nameplate } from "@/components/frontPage/Nameplate";
import { Field, HowThisWorks, Notice } from "@/components/frontPage/yourPaper/kit";
import { SettingScreen, useDraft, type ScreenPlace } from "@/components/frontPage/yourPaper/SettingsList";
import type { Saved } from "@/hooks/useScheduleEdits";
import { MASTHEAD } from "@/lib/frontPage/edition";
import {
  LOOK_VOICE,
  MOTTO_MAX,
  NAME_MAX,
  STANDING_LOOK,
  keepsPlainVoice,
  observerLook,
  observerMasthead,
  observerMotto,
  oneLine,
  withObserverLook,
  withObserverMasthead,
  withObserverMotto,
  withPlainVoice,
  type LookId,
  type PersonalSection,
  type VoiceId,
} from "@/lib/frontPage/readerSettings";
import type { TaskTags } from "@/lib/scheduledTasks";

export interface PaperDress {
  /** The reader's own name for the paper; blank for the standing one. */
  name: string;
  /** The reader's own line under the name; blank for the paper's own. */
  motto: string;
  /** The look the reader's paper wears (lib/frontPage/looks). */
  look: LookId;
  /** The stories keep the plain voice, whatever the look brings. */
  plainVoice: boolean;
}

export const dressOf = (doc: TaskTags | null): PaperDress => ({
  name: (doc && observerMasthead(doc)) ?? "",
  motto: (doc && observerMotto(doc)) ?? "",
  look: doc ? observerLook(doc) : STANDING_LOOK,
  plainVoice: !!doc && keepsPlainVoice(doc),
});

export const withDress = (doc: TaskTags, next: PaperDress): TaskTags =>
  withPlainVoice(
    withObserverLook(withObserverMotto(withObserverMasthead(doc, next.name), next.motto), next.look),
    next.plainVoice,
  );

export const dressSays = ({ name, look }: PaperDress) => `${name || MASTHEAD}, ${LOOK_NAMES[look]}`;

/** What a look's voice does to the stories, for the reader. */
const VOICE_LINE: Record<Exclude<VoiceId, "plain">, string> = {
  letter: "stories are told like a letter, in the order things happened",
  notice: "stories are short, and open with how things stand now",
  programme: "stories open with a person and what they did, like a theatre programme",
  sunday: "stories use short sentences and easy words",
};

/** What the look does to the writing, and the switch for it, on until the reader turns it off; nothing for a look that leaves it alone. */
function VoiceRow({
  look,
  plain,
  onChange,
  disabled,
}: {
  look: LookId;
  plain: boolean;
  onChange: (plain: boolean) => void;
  disabled: boolean;
}) {
  const id = useId();
  const voice = LOOK_VOICE[look];
  if (voice === "plain") return null;
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="text-sm">
        <label htmlFor={id} className="font-medium text-foreground">
          Writing style matches the look
        </label>
        <p id={`${id}-line`} className="text-muted-foreground" data-testid="front-page-voice-line">
          On: from your next paper, {VOICE_LINE[voice]}. Off: {LOOK_NAMES[look]} changes only how your paper looks.
        </p>
      </div>
      <Switch
        id={id}
        aria-describedby={`${id}-line`}
        checked={!plain}
        onCheckedChange={(on) => onChange(!on)}
        disabled={disabled}
      />
    </div>
  );
}

/** The paper's name, the line under it, and what it wears. */
export function NameScreen({
  dress,
  paper,
  byAssistant,
  saving,
  onSave,
  place,
}: {
  dress: PaperDress;
  /** The reader's latest paper, to preview a look on; null while they have none. */
  paper: { html: string; keptPrivate: readonly PersonalSection[] } | null;
  /** The Assistant prints the mornings. */
  byAssistant: boolean;
  saving: boolean;
  onSave: (next: PaperDress) => Promise<Saved>;
  place: ScreenPlace;
}) {
  const [draft, set] = useDraft(dress);
  const ids = useId();
  const next: PaperDress = {
    look: draft.look,
    plainVoice: draft.plainVoice,
    name: oneLine(draft.name, NAME_MAX),
    motto: oneLine(draft.motto, MOTTO_MAX),
  };
  return (
    <SettingScreen
      title="Name and look"
      place={place}
      changed={
        next.name !== dress.name ||
        next.motto !== dress.motto ||
        next.look !== dress.look ||
        next.plainVoice !== dress.plainVoice
      }
      saving={saving}
      onSave={() => onSave(next)}
    >
      {byAssistant && (
        <Notice>
          Your Assistant's morning papers don't use your name and tagline yet, and only wear your look here in the app.
          Their stories keep the usual writing style. Papers you print yourself use everything you set here.
        </Notice>
      )}
      <Nameplate name={next.name} motto={next.motto} />
      <Field label="Name" htmlFor={`${ids}-name`}>
        <Input
          id={`${ids}-name`}
          value={draft.name}
          maxLength={NAME_MAX}
          onChange={(e) => set({ name: e.target.value })}
          placeholder={MASTHEAD}
          autoComplete="off"
          disabled={saving}
        />
      </Field>
      <Field label="Tagline" htmlFor={`${ids}-motto`}>
        <Input
          id={`${ids}-motto`}
          value={draft.motto}
          maxLength={MOTTO_MAX}
          onChange={(e) => set({ motto: e.target.value })}
          placeholder="The line under the name"
          autoComplete="off"
          disabled={saving}
        />
      </Field>
      <LookPicker
        look={draft.look}
        onChange={(look) => set({ look })}
        name={dress.name}
        paper={paper}
        disabled={saving}
      />
      <VoiceRow
        look={draft.look}
        plain={draft.plainVoice}
        onChange={(plainVoice) => set({ plainVoice })}
        disabled={saving}
      />
      <HowThisWorks>
        <p>
          Your papers wear the look here in the app straight away, and on your public page from the next one you print.
        </p>
        <p>The writing style that comes with a look starts with the next paper you print.</p>
      </HowThisWorks>
    </SettingScreen>
  );
}
