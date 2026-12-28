/** The pieces the "Your paper" settings and the first-run questions are made of. */
import * as RadioGroup from "@radix-ui/react-radio-group";
import { Check, ChevronDown, Info } from "lucide-react";
import { BrainLogo } from "@/components/BrainLogo";
import { Chip } from "@/components/ui/chip";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

type Icon = React.ComponentType<{ className?: string }>;

/** Brainstorm AI goes by Brainstorm's own mark, never a generic "AI" sparkle. */
export const HouseMark: Icon = ({ className }) => <BrainLogo size={16} className={className} />;

/** One setting: its name, and what sets it. With `htmlFor` the name is that field's label. */
export function Field({
  label,
  htmlFor,
  id,
  children,
}: {
  label: string;
  htmlFor?: string;
  /** On the name, for a group to be named by. */
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="block text-sm font-medium text-foreground">
          {label}
        </label>
      ) : (
        <p id={id} className="text-sm font-medium text-foreground">
          {label}
        </p>
      )}
      {children}
    </div>
  );
}

/** Something to know before choosing, set apart from the choices. */
export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div role="note" className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm text-foreground">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** The longer explanation, for a reader who asks for it. */
export function HowThisWorks({ children }: { children: React.ReactNode }) {
  return (
    <details className="group text-sm text-muted-foreground">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded font-medium text-brand-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-brand-link [&::-webkit-details-marker]:hidden">
        How this works
        <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-2 space-y-2">{children}</div>
    </details>
  );
}

export interface Way {
  title: string;
  line: string;
  icon: Icon;
}

/** One choice of a few, each with a line saying what it means. */
export function Ways<K extends string>({
  id,
  label,
  ways,
  keys,
  recommended,
  value,
  onChoose,
  disabled = false,
  testId,
}: {
  id: string;
  label: string;
  ways: Record<K, Way>;
  keys: readonly K[];
  recommended?: K;
  /** The one chosen; null for none of them. */
  value: K | null;
  onChoose: (key: K) => void;
  disabled?: boolean;
  testId: string;
}) {
  return (
    // One child of whatever spaces these: the name, unseen, takes no room of its own.
    <div className="relative">
      <span id={id} className="sr-only">
        {label}
      </span>
      <RadioGroup.Root
        value={value ?? ""}
        onValueChange={(v) => onChoose(v as K)}
        aria-labelledby={id}
        disabled={disabled}
        className="grid gap-2"
      >
        {keys.map((key) => {
          const { title, line, icon: Icon } = ways[key];
          const on = value === key;
          return (
            <RadioGroup.Item
              key={key}
              value={key}
              className={cn(
                "flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                on
                  ? "border-brand-accent bg-brand-accent/5 ring-1 ring-brand-accent"
                  : "border-border hover:border-brand-accent/40",
              )}
              data-testid={`${testId}-${key}`}
            >
              <span
                className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"
                aria-hidden="true"
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                  {title}
                  {key === recommended && <Chip tone="emerald">Recommended</Chip>}
                </span>{" "}
                <span className="block text-sm text-muted-foreground">{line}</span>
              </span>
              {on && <Check className="mt-1 h-4 w-4 shrink-0 text-brand-accent" aria-hidden="true" />}
            </RadioGroup.Item>
          );
        })}
      </RadioGroup.Root>
    </div>
  );
}

/** Two short choices side by side. */
export function Pair<K extends string>({
  labelledBy,
  options,
  value,
  onChoose,
  disabled = false,
  testId,
}: {
  labelledBy: string;
  options: readonly (readonly [K, string])[];
  value: K;
  onChoose: (key: K) => void;
  disabled?: boolean;
  testId: string;
}) {
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(v) => v && v !== value && onChoose(v as K)}
      disabled={disabled}
      aria-labelledby={labelledBy}
      className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
    >
      {options.map(([key, says]) => (
        <ToggleGroupItem
          key={key}
          value={key}
          className={cn(
            "h-auto rounded-md px-3 py-1.5 text-sm font-normal transition-colors disabled:opacity-60",
            "text-muted-foreground hover:bg-transparent hover:text-foreground",
            "data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm",
          )}
          data-testid={`${testId}-${key}`}
        >
          {says}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
