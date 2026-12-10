/**
 * The pieces an OpenFumes record is drawn with, on its card (thingCards'
 * OpenFumesCard) and on its page (components/share/things/OpenFumesPage):
 * what it is, its price list, the pump that charged something else, and who
 * it names. Read by lib/openfumes; nothing here parses a tag.
 *
 * Colour says what it communicates: a confirmed price in green, a pump that
 * charged something else in amber. A stale price is dimmed and says its age;
 * an expired one is a dash, as the spec has it.
 */
import { ArrowRightLeft, Award, Check, Fuel, HandCoins, PlugZap, Receipt, Tag, TriangleAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Chip } from "@/components/ui/chip";
import { MentionChip } from "@/components/share/MentionChip";
import { ago } from "@/lib/ago";
import {
  formatUsd,
  fuelLabel,
  pumpWarningActive,
  sourceLabel,
  type OpenFumesRecord,
  type PriceRow,
} from "@/lib/openfumes";
import { nostrUriFor } from "@/lib/shareId";

/** What each record is, in a word and an icon: the card's corner and the page's kicker. */
export const OPENFUMES_KICKER: Record<OpenFumesRecord["type"], { word: string; icon: LucideIcon }> = {
  report: { word: "Gas price report", icon: Fuel },
  station: { word: "Gas station prices", icon: Fuel },
  points: { word: "OpenFumes points", icon: Award },
  pledge: { word: "Price report bounty", icon: HandCoins },
  claim: { word: "Bounty earned", icon: Receipt },
  name: { word: "Gas station name", icon: Tag },
  move: { word: "OpenFumes account move", icon: ArrowRightLeft },
  charging: { word: "Charging price report", icon: PlugZap },
};

/** Who signed it, said under the card: the reporter, the scorer, the pledger. */
export const OPENFUMES_BYLINE: Record<OpenFumesRecord["type"], string> = {
  report: "Reported by",
  station: "Published by",
  points: "Awarded by",
  pledge: "Pledged by",
  claim: "Published by",
  name: "Named by",
  move: "Signed by",
  charging: "Reported by",
};

/**
 * A price list: the fuel, what backs the price (cash, confirmed, where it was
 * read from), and the price on the right. `max` folds the rest behind "+N more".
 */
export function OpenFumesPriceList({
  rows,
  max,
  size = "sm",
  testId,
}: {
  rows: PriceRow[];
  max?: number;
  size?: "sm" | "md";
  testId?: string;
}) {
  if (rows.length === 0) return null;
  const shown = max === undefined ? rows : rows.slice(0, max);
  const text = size === "md" ? "text-sm" : "text-xs";
  return (
    <div data-testid={testId}>
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {shown.map((row) => {
          const old = row.freshness === "stale" || row.freshness === "expired";
          return (
            <li
              key={row.key}
              className={`flex min-w-0 items-center gap-2 px-2.5 ${size === "md" ? "py-2" : "py-1.5"} ${old ? "opacity-60" : ""}`}
              data-freshness={row.freshness}
            >
              <span className={`shrink-0 font-medium text-slate-700 dark:text-slate-200 ${text}`}>
                {fuelLabel(row.fuel)}
              </span>
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                {row.cash && (
                  <Chip size="sm" tone="slate">
                    Cash
                  </Chip>
                )}
                {row.confirmed && (
                  <Chip size="sm" tone="success" icon={Check}>
                    Confirmed
                  </Chip>
                )}
                {row.source && (
                  <Chip size="sm" tone="slate">
                    {sourceLabel(row.source)}
                  </Chip>
                )}
                {row.observedAt !== null && row.freshness !== "fresh" && (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">{ago(row.observedAt)}</span>
                )}
              </span>
              <span
                className={`shrink-0 font-semibold tabular-nums text-slate-900 dark:text-slate-100 ${size === "md" ? "text-base" : "text-sm"}`}
              >
                {row.price}
              </span>
            </li>
          );
        })}
      </ul>
      {max !== undefined && rows.length > max && (
        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
          +{rows.length - max} more {rows.length - max === 1 ? "price" : "prices"}
        </p>
      )}
    </div>
  );
}

/** One pump that showed one price and charged another. */
export interface PumpLine {
  key: string;
  fuel: string;
  shownMills: number;
  chargedMills: number;
  cash: boolean;
  /** How many people have reported it, on a station's warning. */
  reports: number | null;
}

/** The pumps a report or a station's warnings name, from the record; a station's only while active (7 days). */
export function pumpLinesOf(r: OpenFumesRecord, now: number): PumpLine[] {
  if (r.type === "report")
    return r.pump
      .filter((p) => p.mismatch && p.receiptMills !== null)
      .map((p) => ({
        key: p.fuel,
        fuel: p.fuel,
        shownMills: p.mills,
        chargedMills: p.receiptMills ?? p.mills,
        cash: false,
        reports: null,
      }));
  if (r.type === "station")
    return r.pumpWarnings
      .filter((w) => pumpWarningActive(w, now))
      .map((w) => ({
        key: `${w.fuel}:${w.cash ? "cash" : "credit"}`,
        fuel: w.fuel,
        shownMills: w.shownMills,
        chargedMills: w.chargedMills,
        cash: w.cash,
        reports: w.reports,
      }));
  return [];
}

/** A pump that charged something other than it showed, said plainly, in amber. */
export function OpenFumesPumpWarnings({ lines, testId }: { lines: PumpLine[]; testId?: string }) {
  if (lines.length === 0) return null;
  return (
    <div
      className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
      data-testid={testId}
    >
      <p className="flex items-center gap-1 font-semibold">
        <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Pump mismatch
      </p>
      <ul className="mt-0.5 space-y-0.5">
        {lines.map((l) => (
          <li key={l.key}>
            {fuelLabel(l.fuel)}
            {l.cash ? " (cash)" : ""}: the pump showed {formatUsd(l.shownMills)}, charged {formatUsd(l.chargedMills)}
            {l.reports !== null && l.reports > 1 ? ` · ${l.reports} reports` : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Someone the record names, beside what they are to it ("To", "From"): their
 * name and face, linked to their profile — or the name alone (`plain`) inside a
 * card, which is itself a link.
 */
export function OpenFumesPerson({
  label,
  pubkey,
  plain = false,
  testId,
}: {
  label?: string;
  pubkey: string;
  plain?: boolean;
  testId?: string;
}) {
  const uri = nostrUriFor(pubkey);
  if (!uri) return null;
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300" data-testid={testId}>
      {label && <span className="shrink-0 text-slate-500 dark:text-slate-400">{label}</span>}
      <span className="min-w-0 truncate">
        <MentionChip uri={uri} plain={plain} />
      </span>
    </p>
  );
}
