/**
 * The page of an OpenFumes record (lib/openfumes): crowd-sourced US gas and
 * charging prices. Price and place first: the title says what it costs or
 * how many points or sats, one quiet line under it says when and why, then
 * the prices, any pump that charged something else, and the map of where it
 * is. The people a record passes between are their faces and names, as a zap's
 * page shows them; the report a points award or a claim was for is quoted
 * under it, in the hero (lib/kindSurfaces keeps it from being drawn again as
 * a thread above).
 *
 * The words a record carries are shown as written, with Translate under them
 * (TranslateLine, the browser's on-device translator): a bounty's note, and
 * the `alt` of a report, a bounty or a charging price, which names the
 * station or charging site the tags only number. A station name's, a key
 * move's and the scorer's records' `alt` only repeat what the page draws, so
 * they are not shown.
 *
 * Points, claims and station prices mean something only from the OpenFumes
 * scorer's key, which a reader chooses: the page says who signed it (the
 * byline) and claims nothing more.
 *
 * Loaded the first time a page shows an OpenFumes record (components/share/things
 * `LazyOpenFumesHero`): the map, the city list and the icons stay out of
 * every other event page.
 */
import { Fragment, useMemo, type ReactNode } from "react";
import { Link } from "wouter";
import { ExternalLink, MapPin } from "lucide-react";
import { AreasMap } from "@/components/maps/AreasMap";
import { ReadingText } from "@/components/share/ReadingText";
import { TranslateLine } from "@/components/share/TranslateLine";
import { PeopleFlow, PersonCard, QuotedRef, Section } from "@/components/share/activity/parts";
import {
  OPENFUMES_KICKER,
  OpenFumesPriceList,
  OpenFumesPumpWarnings,
  placedTitle,
  placeWords,
  pumpLinesOf,
  stationAddressOf,
} from "@/components/search/openFumesParts";
import { useRefEvents } from "@/hooks/useRefEvents";
import type { EventRef } from "@/lib/activity";
import { PaidChip } from "@/components/search/OpenFumesCard";
import { useClaimPayment } from "@/hooks/useClaimPayment";
import { evidenceLabel, formatUsd, fuelLabel, osmUrl, reasonLabel, speedLabel } from "@/lib/openfumes";
import { expiryWords, freshnessOf, readOpenFumesRecord, type OpenFumesRecord } from "@/lib/openfumesRecord";
import { reportRows, stationRows } from "@/lib/openfumesRows";
import { ago } from "@/lib/ago";
import { safeHref } from "@/lib/safeHref";
import { eventPath } from "@/lib/shareId";
import type { Thing } from "@/lib/thing";
import { Kicker, PageTitle, type PageEvent } from "./shared";

const LINK = "font-medium text-brand-link hover:underline";

/** "Dec 9, 3:40 PM": the full time, for a hover on "40m ago". */
const fullTime = (at: number) =>
  new Date(at * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** "Seen 40m ago", its date on hover. */
function Seen({ verb = "Seen", at }: { verb?: string; at: number }) {
  return (
    <span title={fullTime(at)}>
      {verb} {ago(at)}
    </span>
  );
}

/** The one quiet line under the title: parts joined by a middle dot. */
function MetaLine({ parts, testId }: { parts: ReactNode[]; testId?: string }) {
  const shown = parts.filter((p) => p !== null && p !== undefined && p !== false && p !== "");
  if (shown.length === 0) return null;
  return (
    <p
      className="mt-1 text-sm leading-relaxed text-slate-500 dark:text-slate-400"
      data-testid={testId ?? "openfumes-meta"}
    >
      {shown.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && " · "}
          {p}
        </Fragment>
      ))}
    </p>
  );
}

/** Words the record carries (its `alt`, a bounty's note), as written, with Translate under them. */
function Words({
  text,
  quote = false,
  tags,
  testId,
}: {
  text: string;
  quote?: boolean;
  tags: string[][];
  testId: string;
}) {
  return (
    <div className="mt-3">
      {quote ? (
        <ReadingText
          text={text}
          tags={tags}
          className="border-l-2 border-slate-200 pl-3 dark:border-slate-700"
          testId={testId}
        />
      ) : (
        <p className="text-sm text-slate-600 dark:text-slate-300" data-testid={testId}>
          {text}
        </p>
      )}
      <TranslateLine text={text} />
    </div>
  );
}

/**
 * The record in its author's words, its `alt` (on a report, a bounty or a
 * charging price, where it names the station or the site), with Translate
 * under it. Read here, the one surface that shows it.
 */
function Summary({ event }: { event: PageEvent }) {
  const alt = event.tags.find((t) => t[0] === "alt")?.[1]?.trim();
  return alt ? <Words text={alt} tags={event.tags} testId="openfumes-summary" /> : null;
}

/** Another OpenFumes event this one names (the pledge a claim settles). */
function EventLink({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Link href={eventPath({ id })} className={LINK}>
      {children}
    </Link>
  );
}

/**
 * Where it is: the station's map cell, framed close, and the station on
 * OpenStreetMap under it when it is an element there. With no cell, the
 * OpenStreetMap link alone; with neither, nothing: an id is no place to a reader.
 */
function PlaceMap({ cell, station }: { cell: string | null; station: string | null }) {
  const osm = safeHref(osmUrl(station));
  const link = osm && (
    <a
      href={osm}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-medium text-brand-link hover:underline"
      data-testid="openfumes-osm-link"
    >
      {cell ? "OpenStreetMap" : "The station on OpenStreetMap"}
      <ExternalLink className="h-3 w-3" aria-hidden="true" />
    </a>
  );
  if (!cell)
    return link ? (
      <p className="mt-4 flex items-center gap-1.5 text-sm" data-testid="openfumes-place">
        <MapPin className="h-4 w-4 text-slate-400" aria-hidden="true" />
        {link}
      </p>
    ) : null;
  const near = placeWords(cell);
  return (
    <div className="mt-4" data-testid="openfumes-map">
      <AreasMap cells={[cell]} label={near ? `Map of where it is, ${near}` : "Map of where it is"} closest={16} />
      {link && <p className="mt-1.5 text-right text-xs">{link}</p>}
    </div>
  );
}

function Prices({ r, now }: { r: Extract<OpenFumesRecord, { type: "report" | "station" }>; now: number }) {
  const rows = r.type === "report" ? reportRows(r) : stationRows(r, now);
  return (
    <div className="mt-4 space-y-3">
      <div data-testid="openfumes-page-prices">
        <p className="text-right text-[11px] text-slate-400 dark:text-slate-500">per gallon</p>
        <OpenFumesPriceList rows={rows} size="md" />
      </div>
      <OpenFumesPumpWarnings lines={pumpLinesOf(r, now)} testId="openfumes-page-pump" />
    </div>
  );
}

export function OpenFumesHero({ event, thing }: { event: PageEvent; thing: Thing }) {
  // Everything the page draws (lib/openfumesRecord); it accepts whatever lib/thing did.
  const r = readOpenFumesRecord(event);
  const now = Math.floor(Date.now() / 1000);
  if (!r) return null;
  const kicker = OPENFUMES_KICKER[r.type];
  return (
    <div data-testid="thing-page-openfumes">
      <Kicker icon={kicker.icon}>OpenFumes · {kicker.word}</Kicker>
      {/* A price list says where (its own cell); the other titles are a price, points or sats. */}
      <PageTitle testId="thing-page-title">{placedTitle(r, thing.title, "geohash" in r ? r.geohash : null)}</PageTitle>
      <OpenFumesBody event={event} r={r} now={now} />
    </div>
  );
}

/**
 * The events a points award or a claim names, asked for and quoted: the
 * report that earned them — the reporter's own event, so asked of their
 * outbox too — and the scorer's price list for the station, which holds the
 * map cell the award does not (an address, so asked of the scorer's outbox).
 */
function useNamed(event: PageEvent, r: OpenFumesRecord) {
  const report = r.type === "points" || r.type === "claim" ? r.report : null;
  const reporter = r.type === "points" || r.type === "claim" ? r.reporter : null;
  const address = stationAddressOf(r, event.pubkey);
  const targets = useMemo<EventRef[]>(
    () => [
      ...(report ? [reporter ? { id: report, author: reporter } : { id: report }] : []),
      ...(address ? [{ addr: address }] : []),
    ],
    [report, reporter, address],
  );
  const refs = useRefEvents(targets);
  const reportRef = report ? targets[0] : null;
  // The cell: the scorer's price list's, else the report's own.
  const cellOf = (e: PageEvent | undefined) => {
    const read = e ? readOpenFumesRecord(e) : null;
    return read && "geohash" in read ? read.geohash : null;
  };
  const cell =
    (address ? cellOf(refs.get({ addr: address })) : null) ?? (report ? cellOf(refs.get({ id: report })) : null);
  return { refs, reportRef, cell };
}

function OpenFumesBody({ event, r, now }: { event: PageEvent; r: OpenFumesRecord; now: number }) {
  switch (r.type) {
    case "report":
      return (
        <>
          <MetaLine parts={[r.observedAt !== null && <Seen at={r.observedAt} />]} />
          <Summary event={event} />
          <Prices r={r} now={now} />
          <PlaceMap cell={r.geohash} station={r.station} />
        </>
      );
    case "station": {
      const seen = r.prices.map((p) => p.observedAt);
      const latest = seen.length ? Math.max(...seen) : null;
      return (
        <>
          <MetaLine
            parts={[latest !== null && freshnessOf(latest, now) !== "expired" && <Seen verb="Updated" at={latest} />]}
          />
          <Prices r={r} now={now} />
          <PlaceMap cell={r.geohash} station={r.station} />
        </>
      );
    }
    case "points":
    case "claim":
      return <AwardBody event={event} r={r} />;
    case "pledge":
      return (
        <>
          <MetaLine
            parts={[<span data-testid="openfumes-expiry">{expiryWords(r.expiresAt, now)}</span>, "Paid by the pledger"]}
          />
          <Summary event={event} />
          {r.note && <Words text={r.note} quote tags={event.tags} testId="thing-page-description" />}
          <PlaceMap cell={r.geohash} station={r.station} />
        </>
      );
    case "name":
      return (
        <>
          <MetaLine
            testId="openfumes-evidence"
            parts={r.evidence.map((e, i) => {
              const label = evidenceLabel(e);
              const href = safeHref(e.url);
              if (!label) return null;
              return href ? (
                <a
                  key={i}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1 ${LINK}`}
                >
                  {label}
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : (
                label
              );
            })}
          />
          <PlaceMap cell={r.geohash} station={r.station} />
        </>
      );
    case "move": {
      const [from, to] = r.direction === "to" ? [event.pubkey, r.other] : [r.other, event.pubkey];
      return (
        <>
          <PeopleFlow from={from} to={to} fromKicker="Old key" toKicker="New key" />
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Points, pledges and unpaid claims move once the other key signs too.
          </p>
        </>
      );
    }
    case "charging":
      return (
        <>
          <MetaLine
            parts={[
              r.speed && speedLabel(r.speed),
              r.sessionFeeMills ? `${formatUsd(r.sessionFeeMills)} to start` : null,
              r.observedAt !== null && <Seen at={r.observedAt} />,
            ]}
          />
          <Summary event={event} />
          <PlaceMap cell={r.geohash} station={null} />
        </>
      );
  }
}

/** A bounty's line: paid or not (by its zap receipts), and the pledge it settles. */
function ClaimMeta({ event, r }: { event: PageEvent; r: Extract<OpenFumesRecord, { type: "claim" }> }) {
  const status = useClaimPayment({ id: event.id, pubkey: event.pubkey, reporter: r.reporter, createdAt: r.createdAt });
  return (
    <MetaLine
      parts={[
        status && <PaidChip key="paid" status={status} testId="openfumes-paid" />,
        r.pledge && (
          <span key="pledge">
            Paid by the pledger for <EventLink id={r.pledge}>their pledge</EventLink>
          </span>
        ),
      ]}
    />
  );
}

/** Points for a report, or a bounty a report won: who got them, where, and the report quoted. */
function AwardBody({ event, r }: { event: PageEvent; r: Extract<OpenFumesRecord, { type: "points" | "claim" }> }) {
  const { refs, reportRef, cell } = useNamed(event, r);
  return (
    <>
      {r.type === "points" ? (
        <>
          <MetaLine
            parts={[
              r.reason && reasonLabel(r.reason),
              r.fuel && fuelLabel(r.fuel),
              r.speed && speedLabel(r.speed),
              r.cash && "Cash",
            ]}
          />
          {r.reporter && (
            <div className="mt-4 flex sm:max-w-sm">
              <PersonCard pubkey={r.reporter} kicker="To" testId="openfumes-reporter" />
            </div>
          )}
        </>
      ) : (
        <>
          <ClaimMeta event={event} r={r} />
          <PeopleFlow from={r.pledger} to={r.reporter} fromKicker="Pledged by" toKicker="Won by" />
        </>
      )}
      <PlaceMap cell={cell} station={r.station} />
      {reportRef && (
        <Section kicker={r.type === "points" ? "For this report" : "Won with"} testId="openfumes-report">
          <QuotedRef target={reportRef} refs={refs} />
        </Section>
      )}
    </>
  );
}
