import { useId } from "react";
import { Input } from "@/components/ui/input";
import { LOOK_NAMES, LookPicker } from "@/components/frontPage/LookPicker";
import { Nameplate } from "@/components/frontPage/Nameplate";
import { Field, HowThisWorks, Notice } from "@/components/frontPage/yourPaper/kit";
import { SettingScreen, useDraft, type ScreenPlace } from "@/components/frontPage/yourPaper/SettingsList";
import type { Saved } from "@/hooks/useScheduleEdits";
import { MASTHEAD } from "@/lib/frontPage/edition";
import {
  MOTTO_MAX,
  NAME_MAX,
  STANDING_LOOK,
  observerLook,
  observerMasthead,
  observerMotto,
  oneLine,
  withObserverLook,
  withObserverMasthead,
  withObserverMotto,
  type LookId,
  type PersonalSection,
} from "@/lib/frontPage/readerSettings";
import type { TaskTags } from "@/lib/scheduledTasks";

export interface PaperDress {
  /** The reader's own name for the paper; blank for the standing one. */
  name: string;
  /** The reader's own line under the name; blank for the paper's own. */
  motto: string;
  /** The look the reader's paper wears (lib/frontPage/looks). */
  look: LookId;
}

export const dressOf = (doc: TaskTags | null): PaperDress => ({
  name: (doc && observerMasthead(doc)) ?? "",
  motto: (doc && observerMotto(doc)) ?? "",
  look: doc ? observerLook(doc) : STANDING_LOOK,
});

export const withDress = (doc: TaskTags, next: PaperDress): TaskTags =>
  withObserverLook(withObserverMotto(withObserverMasthead(doc, next.name), next.motto), next.look);

export const dressSays = ({ name, look }: PaperDress) => `${name || MASTHEAD}, ${LOOK_NAMES[look]}`;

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
    name: oneLine(draft.name, NAME_MAX),
    motto: oneLine(draft.motto, MOTTO_MAX),
  };
  return (
    <SettingScreen
      title="Name and look"
      place={place}
      changed={next.name !== dress.name || next.motto !== dress.motto || next.look !== dress.look}
      saving={saving}
      onSave={() => onSave(next)}
    >
      {byAssistant && (
        <Notice>
          Your Assistant's morning papers don't use your name and tagline yet, and only wear your look here in the app.
          Papers you print yourself use all three.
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
      <HowThisWorks>
        <p>
          Your papers wear the look here in the app straight away, and on your public page from the next one you print.
        </p>
      </HowThisWorks>
    </SettingScreen>
  );
}
