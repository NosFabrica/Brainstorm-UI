/**
 * The pieces an OpenFumes record is drawn with, on its card
 * (components/search/OpenFumesCard) and on its page (components/share/things/OpenFumesPage):
 * what it is, its price list, the pump that charged something else, the
 * people it names and where its station is. Read by lib/openfumes and
 * lib/openfumesRecord; nothing here parses a tag. Both load lazily, on the
 * way to a record, so the city list (lib/nearCity) stays out of the entry
 * chunk.
 *
 * Price and place first, the rest quiet: a price list is the fuel, the price
 * and, small beside them, whether it is cash, confirmed or getting old. Colour
 * says what it communicates: a confirmed price in green, a pump that charged
 * something else in amber. A stale price is dimmed and says its age; an
 * expired one is a dash, as the spec has it. People are their names and faces
 * (the profile the app holds or asks for), never a key.
 */
import { useMemo } from "react";
import {
  ArrowRight,
  ArrowRightLeft,
  Award,
  Camera,
  Check,
  Fuel,
  HandCoins,
  PlugZap,
  Receipt,
  Signpost,
  Tag,
  TriangleAlert,
  Trophy,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Chip } from "@/components/ui/chip";
import { ProfileEmojiText } from "@/components/ui/custom-emoji";
import { DefaultAvatarImg } from "@/components/share/DefaultAvatarImg";
import { useFaceProfiles } from "@/components/search/cards";
import { useAddressedEvents } from "@/hooks/useAddressedEvents";
import { ago } from "@/lib/ago";
import { displayNameOf } from "@/lib/displayName";
import { cityNear } from "@/lib/nearCity";
import { formatUsd, fuelLabel, OPENFUMES_STATION_KIND, type OpenFumesType } from "@/lib/openfumes";
import { pumpWarningActive, readOpenFumesRecord, type OpenFumesRecord, type PriceSource } from "@/lib/openfumesRecord";
import { sourceLabel, type PriceRow } from "@/lib/openfumesRows";

/** What each record is, in a word (its kind's name, lib/kindFamily) and an icon: the card's tile and the page's kicker. */
export const OPENFUMES_KICKER: Record<OpenFumesType, { word: string; icon: LucideIcon }> = {
  report: { word: "Gas price report", icon: Fuel },
  station: { word: "Station prices", icon: Fuel },
  points: { word: "Points award", icon: Award },
  pledge: { word: "Price bounty", icon: HandCoins },
  claim: { word: "Bounty claim", icon: Trophy },
  name: { word: "Station name", icon: Tag },
  move: { word: "Account move", icon: ArrowRightLeft },
  charging: { word: "Charging price", icon: PlugZap },
};

/** Who signed it, said under the card: the reporter, the scorer, the pledger. */
export const OPENFUMES_BYLINE: Record<OpenFumesType, string> = {
  report: "Reported by",
  station: "Published by",
  points: "Awarded by",
  pledge: "Pledged by",
  claim: "Published by",
  name: "Named by",
  move: "Signed by",
  charging: "Reported by",
};

const SOURCE_ICON: Record<PriceSource, LucideIcon> = {
  receipt: Receipt,
  photo: Camera,
  sign: Signpost,
  station: Fuel,
};

/**
 * A price list: the fuel and, quietly beside it, cash and the age of an old
 * price; the price on the right, a confirmed one with a green check. The page
 * (`md`) also says what each price was read from, as a small icon. `max`
 * folds the rest behind "+N more".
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
  const page = size === "md";
  return (
    <div data-testid={testId}>
      <ul className={page ? "divide-y divide-slate-100 dark:divide-slate-800" : "space-y-0.5"}>
        {shown.map((row) => {
          const old = row.freshness === "stale" || row.freshness === "expired";
          const SourceIcon = page && row.source ? SOURCE_ICON[row.source] : null;
          return (
            <li
              key={row.key}
              className={`flex min-w-0 items-baseline gap-2 ${page ? "py-2.5" : ""} ${old ? "opacity-60" : ""}`}
              data-freshness={row.freshness}
            >
              <span
                className={`shrink-0 font-medium text-slate-800 dark:text-slate-100 ${page ? "text-base" : "text-sm"}`}
              >
                {fuelLabel(row.fuel)}
              </span>
              <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-xs text-slate-500 dark:text-slate-400">
                {row.cash && <span>cash</span>}
                {SourceIcon && row.source && (
                  <span title={`Read from a ${sourceLabel(row.source).toLowerCase()}`} className="shrink-0">
                    <SourceIcon className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                    <span className="sr-only">Read from a {sourceLabel(row.source).toLowerCase()}</span>
                  </span>
                )}
                {row.observedAt !== null && row.freshness !== "fresh" && <span>{ago(row.observedAt)}</span>}
              </span>
              {row.confirmed &&
                (page ? (
                  <Chip size="sm" tone="success" icon={Check} className="self-center">
                    Confirmed
                  </Chip>
                ) : (
                  <span title="Confirmed by a second driver" className="shrink-0 self-center">
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span className="sr-only">Confirmed</span>
                  </span>
                ))}
              <span
                className={`shrink-0 font-semibold tabular-nums text-slate-900 dark:text-slate-100 ${page ? "text-lg" : "text-sm"}`}
                title={row.freshness === "expired" ? "More than 14 days old" : undefined}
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

/**
 * The pumps a report or a station's warnings name, from the record; a station's only while active (7 days).
 * A report's pump is one that matched none of the receipts for its fuel: one line for each of them, so a
 * receipt for the cash price says cash.
 */
export function pumpLinesOf(r: OpenFumesRecord, now: number): PumpLine[] {
  if (r.type === "report")
    return r.pump
      .filter((p) => p.mismatch)
      .flatMap((p) =>
        p.receipts.map((receipt) => ({
          key: `${p.fuel}:${receipt.cash ? "cash" : "credit"}`,
          fuel: p.fuel,
          shownMills: p.mills,
          chargedMills: receipt.mills,
          cash: receipt.cash,
          reports: null,
        })),
      );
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

/** A pump that charged something other than it showed, said plainly, in amber: one line each. */
export function OpenFumesPumpWarnings({ lines, testId }: { lines: PumpLine[]; testId?: string }) {
  if (lines.length === 0) return null;
  return (
    <ul
      className="space-y-0.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
      data-testid={testId}
    >
      {lines.map((l) => (
        <li key={l.key} className="flex items-start gap-1.5">
          <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-label="Pump mismatch" role="img" />
          <span>
            {fuelLabel(l.fuel)}
            {l.cash ? " cash" : ""} pump showed {formatUsd(l.shownMills)}, charged {formatUsd(l.chargedMills)}
            {l.reports !== null && l.reports > 1 ? ` · ${l.reports} reports` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A face and a name, small, for inside a card (the card is the link). */
function Face({ picture }: { picture?: string }) {
  return (
    <Avatar className="h-5 w-5 shrink-0 border border-slate-200/80 dark:border-slate-800/80">
      {picture ? <AvatarImage src={picture} alt="" className="object-cover" /> : null}
      <AvatarFallback className="overflow-hidden">
        <DefaultAvatarImg />
      </AvatarFallback>
    </Avatar>
  );
}

/**
 * The people a card names, by face and name: one ("To Alice"), or who passed
 * what to whom ("Paul → Rita"). With only the giver known, the giver alone
 * ("Pledged by Paul"). Not links: the card is the link, and their pages are a
 * tap away on the record's own page.
 */
export function OpenFumesPeopleLine({
  from,
  to,
  label,
  fromLabel = "From",
  testId,
}: {
  from?: string | null;
  to: string | null;
  /** Said before a lone receiver: "To". */
  label?: string;
  /** Said before a lone giver, when there is no receiver: "Pledged by". */
  fromLabel?: string;
  testId?: string;
}) {
  const keys = useMemo(() => [from, to].filter((k): k is string => !!k), [from, to]);
  const profiles = useFaceProfiles(keys);
  if (!to && !from) return null;
  const person = (pk: string) => (
    <span className="flex min-w-0 items-center gap-1.5" data-testid="openfumes-person">
      <Face picture={profiles.get(pk)?.picture} />
      <span className="truncate font-medium text-slate-700 dark:text-slate-200">
        <ProfileEmojiText pubkey={pk} text={displayNameOf(profiles.get(pk), pk, "npub12")} />
      </span>
    </span>
  );
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400" data-testid={testId}>
      {label && !from && <span className="shrink-0">{label}</span>}
      {from && !to && <span className="shrink-0">{fromLabel}</span>}
      {from && person(from)}
      {from && to && <ArrowRight className="h-3 w-3 shrink-0" aria-label="to" role="img" />}
      {to && person(to)}
    </p>
  );
}

/**
 * Where a cell is, in words: "near Washington" (lib/nearCity, from a list the
 * app holds, so nothing is asked of a server). Null when no city the list
 * knows is near, or there is no cell.
 */
export function placeWords(cell: string | null | undefined): string | null {
  const city = cell ? cityNear(cell) : null;
  return city ? `near ${city}` : null;
}

/**
 * The record's title with its place where the place is the point: a price
 * list reads "Gas prices near Washington". Every other title (a price, points,
 * sats, a name) stands as lib/openfumes says it.
 */
export function placedTitle(record: OpenFumesRecord, title: string, cell: string | null): string {
  if (record.type !== "report" && record.type !== "station") return title;
  const where = placeWords(cell);
  return where ? `${title} ${where}` : title;
}

/**
 * The scorer's price list for the station a points award or a claim names:
 * the scorer signs both, so it is `31573:<their key>:<station>`, one exact
 * address. It carries the station's map cell, which the award and the claim
 * do not.
 */
export function stationAddressOf(record: OpenFumesRecord, signer: string): string | null {
  if ((record.type !== "points" && record.type !== "claim") || !record.station) return null;
  return `${OPENFUMES_STATION_KIND}:${signer}:${record.station}`;
}

/**
 * The map cell of the place a record is about: its own `g`, or for a points
 * award or claim, the one on the scorer's price list for that station —
 * asked with a tab's other cards in one request (useAddressedEvents), and
 * from the store alone inside a quote (`ask: false`).
 */
export function useOpenFumesCell(
  record: OpenFumesRecord,
  signer: string,
  { ask = true }: { ask?: boolean } = {},
): string | null {
  const own = "geohash" in record ? record.geohash : null;
  const address = own ? null : stationAddressOf(record, signer);
  const addresses = useMemo(() => (address ? [address] : []), [address]);
  const { get } = useAddressedEvents(addresses, { ask });
  if (own) return own;
  const held = address ? get(address) : undefined;
  const station = held ? readOpenFumesRecord(held) : null;
  return station?.type === "station" ? station.geohash : null;
}
