import { useMemo } from "react";
import { Globe, Lock } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, Notice, Ways, type Way } from "@/components/frontPage/yourPaper/kit";
import { SettingScreen, useDraft, type ScreenPlace } from "@/components/frontPage/yourPaper/SettingsList";
import type { Saved } from "@/hooks/useScheduleEdits";
import { PERSONAL_SECTIONS, type PersonalSection } from "@/lib/frontPage/readerSettings";

type Audience = "anyone" | "me";

export interface ReadersChoice {
  /** Papers printed here go on the reader's public page. */
  anyone: boolean;
  /** The sections left out of the copy that goes there; null while the schedule can't be read. */
  leftOut: PersonalSection[] | null;
}

const AUDIENCES: Record<Audience, Way> = {
  anyone: { title: "Anyone", line: "They go on your public page, which you can share.", icon: Globe },
  me: { title: "Only me", line: "They stay on this device.", icon: Lock },
};

const SECTIONS: Record<PersonalSection, string> = {
  weather: "Weather",
  teams: "Teams",
  topics: "Topics",
  outlets: "Outlets",
};

export const readersSay = (anyone: boolean, byAssistant: boolean) =>
  anyone ? "Anyone" : byAssistant ? "Only you, except morning papers" : "Only you";

/**
 * Who can read the reader's papers, and what is left out of the copy others see (lib/frontPage/
 * personal `publishedCopy`). The choice is for papers printed here: the Assistant's are always
 * public, which is said while it prints them, with the way to change who does.
 */
export function ReadersScreen({
  choice,
  byAssistant,
  saving,
  onSave,
  links,
  place,
}: {
  choice: ReadersChoice;
  byAssistant: boolean;
  saving: boolean;
  onSave: (next: ReadersChoice) => Promise<Saved>;
  /** The way to the reader's public page, once there is one. */
  links?: React.ReactNode;
  place: ScreenPlace<"morning">;
}) {
  const held = useMemo(
    () => ({ who: (choice.anyone ? "anyone" : "me") as Audience, leftOut: choice.leftOut }),
    [choice.anyone, choice.leftOut],
  );
  const [draft, set] = useDraft(held);
  const { leftOut } = draft;
  const anyone = draft.who === "anyone";
  return (
    <SettingScreen
      title="Who can read it"
      place={place}
      changed={JSON.stringify(draft) !== JSON.stringify(held)}
      saving={saving}
      onSave={() => onSave({ anyone, leftOut })}
    >
      <Field label={byAssistant ? "Papers you print yourself" : "Your papers"}>
        <Ways
          id="front-page-readers"
          label="Who can read it"
          ways={AUDIENCES}
          keys={["anyone", "me"]}
          value={draft.who}
          onChoose={(who) => set({ who })}
          disabled={saving}
          testId="front-page-readers"
        />
      </Field>
      {anyone && leftOut && (
        <Field label="Leave these out of the public copy">
          <div className="divide-y divide-border rounded-xl border border-border">
            {PERSONAL_SECTIONS.map((section) => (
              <label
                key={section}
                className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm text-foreground"
              >
                <Checkbox
                  checked={leftOut.includes(section)}
                  disabled={saving}
                  onCheckedChange={(on) =>
                    set({
                      leftOut: PERSONAL_SECTIONS.filter((s) => (s === section ? on === true : leftOut.includes(s))),
                    })
                  }
                  data-testid={`front-page-left-out-${section}`}
                />
                {SECTIONS[section]}
              </label>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            You still see them in your own copy, on this device. This starts with the next paper you print.
          </p>
        </Field>
      )}
      {byAssistant && (
        <Field label="Morning papers">
          <Notice>
            Anyone can read the papers your Assistant prints.{" "}
            <button
              type="button"
              className="font-medium text-brand-primary underline dark:text-brand-link"
              onClick={() => place.goTo("morning")}
            >
              Change who prints
            </button>
          </Notice>
        </Field>
      )}
      {links}
    </SettingScreen>
  );
}
