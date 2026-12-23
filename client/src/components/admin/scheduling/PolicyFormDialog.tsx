import { useState } from "react";
import { z } from "zod";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { CreateSchedulingBody, SchedulingItem, UpdateSchedulingBody } from "@/services/api";
import { AI_DEFAULT_WINDOW_SECONDS, AI_INT_MAX } from "./aiLimit";

const UNIT_OPTIONS: Array<{ label: string; seconds: number }> = [
  { label: "Seconds", seconds: 1 },
  { label: "Minutes", seconds: 60 },
  { label: "Hours", seconds: 3600 },
  { label: "Days", seconds: 86400 },
];

/** Largest whole unit that divides `seconds` evenly (lossless round-trip). */
function decompose(seconds: number): { value: number; unit: number } {
  for (const { seconds: unit } of [...UNIT_OPTIONS].reverse()) {
    if (seconds % unit === 0) return { value: seconds / unit, unit };
  }
  return { value: seconds, unit: 1 };
}

const schema = z.object({
  name: z.string().min(1, "Name is required"),
  schedule_interval_seconds: z.number().int().positive("Interval must be at least 1 second"),
  priority: z
    .number()
    .int("Priority must be between 0 and 10")
    .min(0, "Priority must be between 0 and 10")
    .max(10, "Priority must be between 0 and 10"),
  enabled: z.boolean(),
  is_default: z.boolean(),
  is_public: z.boolean(),
  support_included: z.boolean(),
  score_tuning_included: z.boolean(),
  manual_quota_limit: z.number().int().min(0, "Quota must be zero or more"),
  manual_quota_window_seconds: z.number().int().positive("Window must be at least 1 second"),
  ai_token_limit: z
    .number({ error: "Enter a whole number of tokens, or leave it empty" })
    .int("Enter a whole number of tokens, or leave it empty")
    .min(0, "Enter a whole number of tokens, or leave it empty")
    .max(AI_INT_MAX, `At most ${AI_INT_MAX.toLocaleString("en")} tokens`)
    .nullable(),
  ai_token_window_seconds: z
    .number({ error: "Window must be at least 1 second" })
    .int("Window must be at least 1 second")
    .positive("Window must be at least 1 second")
    .max(AI_INT_MAX, "Window must be under 68 years"),
});

type Body = z.infer<typeof schema>;

export interface PolicyFormDialogProps {
  open: boolean;
  mode: "create" | "edit";
  initial?: SchedulingItem;
  submitting?: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (body: CreateSchedulingBody | UpdateSchedulingBody) => void | Promise<void>;
}

export function PolicyFormDialog({ open, mode, initial, submitting, onOpenChange, onSubmit }: PolicyFormDialogProps) {
  const DEFAULTS = {
    name: "",
    schedule_interval_seconds: 604800,
    priority: 0,
    enabled: true,
    is_default: false,
    is_public: false,
    support_included: false,
    score_tuning_included: false,
    manual_quota_limit: 20,
    manual_quota_window_seconds: 604800,
    ai_token_limit: null,
    ai_token_window_seconds: AI_DEFAULT_WINDOW_SECONDS,
  };
  // A server too old to report a field leaves it unset; the defaults decide.
  const seed: Body = {
    ...DEFAULTS,
    ...initial,
    is_public: initial?.is_public ?? false,
    support_included: initial?.support_included ?? false,
    score_tuning_included: initial?.score_tuning_included ?? false,
    // A server older than the AI gateway reports neither: show the defaults,
    // which the diff then sends only if the admin changes them.
    ai_token_limit: initial?.ai_token_limit ?? null,
    ai_token_window_seconds: initial?.ai_token_window_seconds ?? AI_DEFAULT_WINDOW_SECONDS,
  };
  const interval = decompose(seed.schedule_interval_seconds);
  const window = decompose(seed.manual_quota_window_seconds);
  const aiWindow = decompose(seed.ai_token_window_seconds);

  const [name, setName] = useState(seed.name);
  const [priority, setPriority] = useState(String(seed.priority));
  const [intervalValue, setIntervalValue] = useState(String(interval.value));
  const [intervalUnit, setIntervalUnit] = useState(String(interval.unit));
  const [quotaLimit, setQuotaLimit] = useState(String(seed.manual_quota_limit));
  const [windowValue, setWindowValue] = useState(String(window.value));
  const [windowUnit, setWindowUnit] = useState(String(window.unit));
  const [aiLimit, setAiLimit] = useState(seed.ai_token_limit === null ? "" : String(seed.ai_token_limit));
  const [aiWindowValue, setAiWindowValue] = useState(String(aiWindow.value));
  const [aiWindowUnit, setAiWindowUnit] = useState(String(aiWindow.unit));
  const [enabled, setEnabled] = useState(seed.enabled);
  const [isDefault, setIsDefault] = useState(seed.is_default);
  const [isPublic, setIsPublic] = useState(seed.is_public);
  const [supportIncluded, setSupportIncluded] = useState(seed.support_included);
  const [scoreTuningIncluded, setScoreTuningIncluded] = useState(seed.score_tuning_included);
  const [errors, setErrors] = useState<Partial<Record<keyof Body, string>>>({});

  function buildBody(): Body {
    return {
      name: name.trim(),
      schedule_interval_seconds: Math.round(Number(intervalValue) * Number(intervalUnit)),
      priority: Number(priority),
      enabled,
      is_default: isDefault,
      is_public: isPublic,
      support_included: supportIncluded,
      score_tuning_included: scoreTuningIncluded,
      manual_quota_limit: Number(quotaLimit),
      manual_quota_window_seconds: Math.round(Number(windowValue) * Number(windowUnit)),
      // Empty is no limit. `Number("")` would be 0, which is no AI: the opposite.
      ai_token_limit: aiLimit.trim() === "" ? null : Number(aiLimit),
      ai_token_window_seconds: Math.round(Number(aiWindowValue) * Number(aiWindowUnit)),
    };
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const body = buildBody();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      const next: Partial<Record<keyof Body, string>> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof Body;
        if (!next[key]) next[key] = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    // `void`: the parent reports its own failure.
    if (mode === "edit" && initial) {
      const diff: UpdateSchedulingBody = {};
      (Object.keys(body) as Array<keyof Body>).forEach((k) => {
        if (body[k] !== seed[k]) {
          (diff as Record<string, unknown>)[k] = body[k];
        }
      });
      void onSubmit(diff);
    } else {
      void onSubmit(body);
    }
  }

  const showDefaultWarning = isDefault && !seed.is_default;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{mode === "create" ? "New scheduling policy" : "Edit scheduling policy"}</DialogTitle>
          <DialogDescription>
            Set the recalculation cadence, manual-recalc quota and Brainstorm AI allowance for this tier.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="policy-name">Name</Label>
            <Input id="policy-name" value={name} onChange={(e) => setName(e.target.value)} />
            {errors.name && <p className="text-xs text-red-500">{errors.name}</p>}
          </div>

          <div>
            <Label htmlFor="policy-priority">Priority</Label>
            <Input id="policy-priority" type="number" value={priority} onChange={(e) => setPriority(e.target.value)} />
            {errors.priority && <p className="text-xs text-red-500">{errors.priority}</p>}
          </div>

          <div>
            <Label htmlFor="policy-interval">Recalculation interval</Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_9rem]">
              <Input
                id="policy-interval"
                type="number"
                value={intervalValue}
                onChange={(e) => setIntervalValue(e.target.value)}
              />
              <select
                id="policy-interval-unit"
                aria-label="Interval unit"
                className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-accent/30"
                value={intervalUnit}
                onChange={(e) => setIntervalUnit(e.target.value)}
              >
                {UNIT_OPTIONS.map((u) => (
                  <option key={u.seconds} value={u.seconds}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>
            {errors.schedule_interval_seconds && (
              <p className="mt-1 text-xs text-red-500">{errors.schedule_interval_seconds}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="policy-quota-limit">Manual quota limit</Label>
              <Input
                id="policy-quota-limit"
                type="number"
                value={quotaLimit}
                onChange={(e) => setQuotaLimit(e.target.value)}
              />
              {errors.manual_quota_limit && <p className="mt-1 text-xs text-red-500">{errors.manual_quota_limit}</p>}
            </div>
            <div>
              <Label htmlFor="policy-quota-window">Quota window</Label>
              <div className="grid grid-cols-[1fr_8rem] gap-2">
                <Input
                  id="policy-quota-window"
                  type="number"
                  value={windowValue}
                  onChange={(e) => setWindowValue(e.target.value)}
                />
                <select
                  id="policy-quota-window-unit"
                  aria-label="Quota window unit"
                  className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-accent/30"
                  value={windowUnit}
                  onChange={(e) => setWindowUnit(e.target.value)}
                >
                  {UNIT_OPTIONS.map((u) => (
                    <option key={u.seconds} value={u.seconds}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </div>
              {errors.manual_quota_window_seconds && (
                <p className="mt-1 text-xs text-red-500">{errors.manual_quota_window_seconds}</p>
              )}
            </div>
          </div>

          <div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="policy-ai-limit">AI token limit</Label>
                <Input
                  id="policy-ai-limit"
                  type="number"
                  placeholder="No limit"
                  value={aiLimit}
                  onChange={(e) => setAiLimit(e.target.value)}
                  aria-describedby="policy-ai-help"
                />
                {errors.ai_token_limit && <p className="mt-1 text-xs text-red-500">{errors.ai_token_limit}</p>}
              </div>
              <div>
                <Label htmlFor="policy-ai-window">AI window</Label>
                <div className="grid grid-cols-[1fr_8rem] gap-2">
                  <Input
                    id="policy-ai-window"
                    type="number"
                    value={aiWindowValue}
                    onChange={(e) => setAiWindowValue(e.target.value)}
                  />
                  <select
                    id="policy-ai-window-unit"
                    aria-label="AI window unit"
                    className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-accent/30"
                    value={aiWindowUnit}
                    onChange={(e) => setAiWindowUnit(e.target.value)}
                  >
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u.seconds} value={u.seconds}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </div>
                {errors.ai_token_window_seconds && (
                  <p className="mt-1 text-xs text-red-500">{errors.ai_token_window_seconds}</p>
                )}
              </div>
            </div>
            <p id="policy-ai-help" className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Brainstorm AI tokens each user on this policy may spend in a rolling window, counting the Assistant, the
              browser print and the Observer. Leave it empty for no limit; 0 turns Brainstorm AI off.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              id="policy-enabled"
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            <Label htmlFor="policy-enabled">Enabled</Label>
          </div>

          <div className="flex items-center gap-2">
            <input
              id="policy-default"
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
            />
            <Label htmlFor="policy-default">Default policy</Label>
          </div>

          <div>
            <div className="flex items-center gap-2">
              <input
                id="policy-public"
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
              />
              <Label htmlFor="policy-public">Public</Label>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              A plan mapped to this policy can be sold on the pricing page.
            </p>
          </div>

          <div>
            <div className="flex items-center gap-2">
              <input
                id="policy-support"
                type="checkbox"
                checked={supportIncluded}
                onChange={(e) => setSupportIncluded(e.target.checked)}
              />
              <Label htmlFor="policy-support">Includes priority support</Label>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Users on this policy can file support tickets. Without it they can still read the ones they have.
            </p>
          </div>

          <div>
            <div className="flex items-center gap-2">
              <input
                id="policy-score-tuning"
                type="checkbox"
                checked={scoreTuningIncluded}
                onChange={(e) => setScoreTuningIncluded(e.target.checked)}
              />
              <Label htmlFor="policy-score-tuning">Includes score tuning</Label>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Users on this policy can choose their score algorithm and edit their weights. Without it their runs use
              the built-in presets.
            </p>
          </div>
          {showDefaultWarning && (
            <p className="text-xs text-amber-500">
              This unsets the current default policy — exactly one default is allowed.
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {mode === "create" ? "Create policy" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
