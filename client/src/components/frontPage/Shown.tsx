import { Globe, Lock } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import type { PersonalSection } from "@/lib/frontPage/readerSettings";

/**
 * Whether one of the reader's own sections goes into the paper they publish, beside its
 * heading: the choice, and what it means said in a word (lib/frontPage/readerSettings
 * `privateSections`).
 */
export function Shown({
  section,
  shown,
  disabled,
  onChange,
}: {
  section: PersonalSection;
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
