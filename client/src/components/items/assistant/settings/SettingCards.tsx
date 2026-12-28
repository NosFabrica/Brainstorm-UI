/**
 * What the Brainstorm Assistant's chat shows of a settings change it asked for (lib/assistant
 * `change_setting`). One made at once says so, with Undo. One that waits shows what it would do
 * (a list before and after) and is the person's to confirm or decline: nothing is signed or saved
 * until they confirm.
 */
import { useMemo, type MouseEvent } from "react";
import { Link } from "wouter";
import { Loader2, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { pageFor } from "@/lib/assistant/pages/catalog";
import { choiceLabel, settingOf } from "@/lib/assistant/settings/catalog";
import { nameOf } from "@/lib/displayName";
import type { HeldChange } from "@/components/items/assistant/conversationStore";

const WHERE: Record<string, string> = {
  device: "On this device",
  server: "Saved to your Brainstorm account",
  signed: "Signed and published by you",
};

export function SettingCard({
  change,
  working,
  onConfirm,
  onDecline,
  onUndo,
  onOpen,
}: {
  change: HeldChange;
  /** This change is being applied. */
  working: boolean;
  onConfirm: () => void;
  onDecline: () => void;
  onUndo: () => void;
  onOpen: (e: MouseEvent) => void;
}) {
  const setting = settingOf(change.setting);
  const people = useMemo(
    () => (change.type === "list" && change.setting === "muted" ? [...change.before, ...change.after] : []),
    [change],
  );
  const profiles = useLiveProfiles(people);
  if (!setting) return null;
  const said = (x: string) => (change.setting === "muted" ? nameOf(x, profiles) : x);
  const page = setting.page ? pageFor(setting.page) : null;
  const where = page && "path" in page ? page : null;

  return (
    <Card className="space-y-2 p-3" data-testid="assistant-setting" data-setting={change.setting}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[11px] text-slate-400 dark:text-slate-500">
        <p className="font-medium uppercase tracking-wide">{setting.name}</p>
        <p>{WHERE[setting.held]}</p>
      </div>

      {change.type === "choice" ? (
        <p className="text-sm text-slate-800 dark:text-slate-100" data-testid="assistant-setting-choice">
          <span className="text-slate-500 line-through dark:text-slate-400">{choiceLabel(setting, change.from)}</span>
          {" → "}
          <span className="font-medium">{choiceLabel(setting, change.to)}</span>
        </p>
      ) : (
        <ul className="space-y-0.5 text-sm" data-testid="assistant-setting-list">
          {change.add.map((x) => (
            <li key={`+${x}`} className="flex items-center gap-1.5 break-all text-emerald-700 dark:text-emerald-400">
              <Plus className="h-3.5 w-3.5 shrink-0" aria-label="Added" /> {said(x)}
            </li>
          ))}
          {change.remove.map((x) => (
            <li key={`-${x}`} className="flex items-center gap-1.5 break-all text-rose-700 dark:text-rose-400">
              <Minus className="h-3.5 w-3.5 shrink-0" aria-label="Taken off" /> {said(x)}
            </li>
          ))}
          {change.setting !== "muted" && (
            <li className="pt-1 text-xs text-slate-500 dark:text-slate-400" data-testid="assistant-setting-after">
              {change.after.length
                ? `Afterwards: ${change.after.map(said).join(", ")}`
                : "Afterwards the list is empty."}
            </li>
          )}
        </ul>
      )}

      {change.state === "waiting" ? (
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={onConfirm} disabled={working} data-testid="assistant-setting-confirm">
            {working ? (
              <>
                <Loader2 className="mr-1 h-4 w-4 animate-spin" /> Applying…
              </>
            ) : setting.held === "signed" ? (
              "Sign and publish"
            ) : (
              "Confirm"
            )}
          </Button>
          <button
            type="button"
            onClick={onDecline}
            disabled={working}
            className="text-xs text-slate-500 hover:text-slate-900 hover:underline disabled:opacity-50 dark:text-slate-400 dark:hover:text-slate-100"
            data-testid="assistant-setting-decline"
          >
            Not now
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" data-testid="assistant-setting-state">
          <span className="text-slate-500 dark:text-slate-400">
            {change.state === "applied"
              ? "Changed."
              : change.state === "undone"
                ? "Undone."
                : change.state === "declined"
                  ? "Nothing changed."
                  : `Couldn't change it: ${(change.error ?? "try again").replace(/\.$/, "")}.`}
          </span>
          {change.state === "applied" && setting.held === "device" && (
            <button
              type="button"
              onClick={onUndo}
              className="text-brand-link hover:underline"
              data-testid="assistant-setting-undo"
            >
              Undo
            </button>
          )}
          {change.state === "failed" && (
            <button
              type="button"
              onClick={onConfirm}
              disabled={working}
              className="text-brand-link hover:underline disabled:opacity-50"
              data-testid="assistant-setting-retry"
            >
              Try again
            </button>
          )}
          {where && (
            <Link href={where.path} onClick={onOpen} className="ml-auto text-brand-link hover:underline">
              See it in {where.name}
            </Link>
          )}
        </div>
      )}
    </Card>
  );
}
