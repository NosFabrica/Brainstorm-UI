/**
 * The page of an OpenFumes record (lib/openfumes): crowd-sourced US gas and
 * charging prices. A report or a station's prices lead with the price list and
 * any pump that charged something else, then when it was seen, the station on
 * OpenStreetMap and a map of where it is. Points, a bounty and its claim say
 * the sats or points, why, and the people they pass between; a station name
 * says where it was seen; a key move names the other key.
 *
 * Points, claims and station prices mean something only from the OpenFumes
 * scorer's key, which a reader chooses: the page says who signed it (the
 * byline) and claims nothing more.
 */
import { Link } from "wouter";
import { Chip } from "@/components/ui/chip";
import { AreasMap } from "@/components/maps/AreasMap";
import { ReadingText } from "@/components/share/ReadingText";
import {
  OPENFUMES_KICKER,
  OpenFumesPerson,
  OpenFumesPriceList,
  OpenFumesPumpWarnings,
  pumpLinesOf,
} from "@/components/search/openFumesParts";
import {
  claimOverdue,
  expiryWords,
  formatUsd,
  fuelLabel,
  freshnessOf,
  placeIdWords,
  pledgeExpired,
  reasonLabel,
  reportRows,
  speedLabel,
  stationRows,
  evidenceLabel,
  osmUrl,
  type OpenFumesRecord,
} from "@/lib/openfumes";
import { ago } from "@/lib/ago";
import { safeHref } from "@/lib/safeHref";
import { eventPath } from "@/lib/shareId";
import type { Thing } from "@/lib/thing";
import type { Detail } from "./types";
import { InfoBox, FactRows, Kicker, PageTitle } from "./shared";

const LINK = "font-medium text-brand-link hover:underline";

/** "Dec 9, 3:40 PM · 2h ago". */
const when = (at: number) =>
  `${new Date(at * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · ${ago(at)}`;

/** The station or charger: on OpenStreetMap when its id is an element there, else the id in words. */
function PlaceLink({ id }: { id: string }) {
  const href = safeHref(osmUrl(id));
  if (!href)
    return <span className="break-all font-mono text-xs text-slate-600 dark:text-slate-300">{placeIdWords(id)}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={LINK} data-testid="openfumes-osm-link">
      Open in OpenStreetMap
    </a>
  );
}

/** Another OpenFumes event this one names (the report that earned points, the pledge a claim settles). */
function EventLink({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <Link href={eventPath({ id })} className={LINK}>
      {children}
    </Link>
  );
}

/** Where it is: the station's geohash cell, framed close. */
function StationMap({ geohash }: { geohash: string | null }) {
  if (!geohash) return null;
  return (
    <div className="mt-4" data-testid="openfumes-map">
      <AreasMap cells={[geohash]} label="Map of where the station is" closest={16} />
    </div>
  );
}

function Prices({ r, now }: { r: Extract<OpenFumesRecord, { type: "report" | "station" }>; now: number }) {
  const rows = r.type === "report" ? reportRows(r) : stationRows(r, now);
  const pumps = pumpLinesOf(r, now);
  return (
    <div className="mt-4 space-y-3">
      <InfoBox label="Price per gallon" icon={OPENFUMES_KICKER[r.type].icon} testId="openfumes-page-prices">
        <OpenFumesPriceList rows={rows} size="md" />
        {r.type === "station" && rows.some((row) => row.freshness === "expired") && (
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">A dash is a price more than 14 days old.</p>
        )}
      </InfoBox>
      <OpenFumesPumpWarnings lines={pumps} testId="openfumes-page-pump" />
    </div>
  );
}

export function OpenFumesHero({ thing, detail }: { thing: Thing; detail: Detail<"openfumes"> }) {
  const r = detail.record;
  const now = Math.floor(Date.now() / 1000);
  const kicker = OPENFUMES_KICKER[r.type];
  return (
    <div data-testid="thing-page-openfumes">
      <Kicker icon={kicker.icon}>{kicker.word === thing.title ? "OpenFumes" : `OpenFumes · ${kicker.word}`}</Kicker>
      <PageTitle testId="thing-page-title">{thing.title}</PageTitle>
      <OpenFumesBody thing={thing} r={r} now={now} />
    </div>
  );
}

function OpenFumesBody({ thing, r, now }: { thing: Thing; r: OpenFumesRecord; now: number }) {
  switch (r.type) {
    case "report":
      return (
        <>
          <Prices r={r} now={now} />
          <div className="mt-4">
            <FactRows
              rows={[
                ["Seen", r.observedAt !== null ? when(r.observedAt) : null],
                ["Station", r.station ? <PlaceLink id={r.station} /> : null],
              ]}
            />
          </div>
          <StationMap geohash={r.geohash} />
        </>
      );
    case "station": {
      const seen = r.prices.map((p) => p.observedAt);
      const latest = seen.length ? Math.max(...seen) : null;
      return (
        <>
          <Prices r={r} now={now} />
          <div className="mt-4">
            <FactRows
              rows={[
                ["Last seen", latest !== null && freshnessOf(latest, now) !== "expired" ? when(latest) : null],
                ["Station", r.station ? <PlaceLink id={r.station} /> : null],
              ]}
            />
          </div>
          <StationMap geohash={r.geohash} />
        </>
      );
    }
    case "points":
      return (
        <div className="mt-3 space-y-3">
          {r.reason && <p className="text-sm text-slate-700 dark:text-slate-200">{reasonLabel(r.reason)}</p>}
          <FactRows
            rows={[
              ["To", r.reporter ? <OpenFumesPerson pubkey={r.reporter} testId="openfumes-reporter" /> : null],
              ["Fuel", r.fuel ? fuelLabel(r.fuel) : null],
              ["Charger", r.speed ? speedLabel(r.speed) : null],
              ["Payment", r.cash ? "Cash" : null],
              ["Station", r.station ? <PlaceLink id={r.station} /> : null],
              ["Charger site", r.charger ? <PlaceLink id={r.charger} /> : null],
              ["For", r.report ? <EventLink id={r.report}>The report that earned them</EventLink> : null],
            ]}
          />
        </div>
      );
    case "pledge": {
      const expired = pledgeExpired(r.expiresAt, now);
      return (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip size="sm" tone="slate">
              {r.fuel ? fuelLabel(r.fuel) : "Any fuel"}
            </Chip>
            {r.expiresAt !== null && (
              <Chip size="sm" tone={expired ? "slate" : "brand"}>
                {expiryWords(r.expiresAt, now)}
              </Chip>
            )}
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Pledged to whoever next reports a price at this station
            {r.fuel ? ` for ${fuelLabel(r.fuel)}` : ""}. A pledge is a promise, paid by the pledger, not held by anyone.
          </p>
          {thing.description && (
            <ReadingText text={thing.description} tags={thing.emoji} testId="thing-page-description" />
          )}
          <FactRows rows={[["Station", r.station ? <PlaceLink id={r.station} /> : null]]} />
          <StationMap geohash={r.geohash} />
        </div>
      );
    }
    case "claim":
      return (
        <div className="mt-3 space-y-3">
          {claimOverdue(r.createdAt, now) && (
            <Chip size="sm" tone="warning">
              Unpaid after 14 days
            </Chip>
          )}
          <FactRows
            rows={[
              ["From", r.pledger ? <OpenFumesPerson pubkey={r.pledger} testId="openfumes-pledger" /> : null],
              ["To", r.reporter ? <OpenFumesPerson pubkey={r.reporter} testId="openfumes-claim-reporter" /> : null],
              ["Bounty", r.pledge ? <EventLink id={r.pledge}>The pledge</EventLink> : null],
              ["Won by", r.report ? <EventLink id={r.report}>The winning report</EventLink> : null],
              ["Station", r.station ? <PlaceLink id={r.station} /> : null],
            ]}
          />
        </div>
      );
    case "name":
      return (
        <div className="mt-3 space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            A driver&rsquo;s name for a gas station OpenStreetMap has no name for.
          </p>
          <FactRows
            rows={[
              [
                "Seen",
                r.evidence.length ? (
                  <span className="flex flex-wrap gap-1.5">
                    {r.evidence.map((e, i) => {
                      const label = evidenceLabel(e);
                      const href = safeHref(e.url);
                      if (!label) return null;
                      return href ? (
                        <a key={i} href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
                          {label}
                        </a>
                      ) : (
                        <Chip key={i} size="sm" tone="slate">
                          {label}
                        </Chip>
                      );
                    })}
                  </span>
                ) : null,
              ],
              ["Station", r.station ? <PlaceLink id={r.station} /> : null],
            ]}
          />
          <StationMap geohash={r.geohash} />
        </div>
      );
    case "move":
      return (
        <div className="mt-3 space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {r.direction === "to"
              ? "This key moves its OpenFumes points, pledges and unpaid claims to another key. Nothing moves until the other key signs its half."
              : "This key takes over another key's OpenFumes points, pledges and unpaid claims. Nothing moves until the other key signs its half."}
          </p>
          <OpenFumesPerson
            label={r.direction === "to" ? "To" : "From"}
            pubkey={r.other}
            testId="openfumes-move-other"
          />
        </div>
      );
    case "charging":
      return (
        <div className="mt-3 space-y-3">
          <FactRows
            rows={[
              ["Charger", r.speed ? speedLabel(r.speed) : null],
              ["Session fee", r.sessionFeeMills ? formatUsd(r.sessionFeeMills) : null],
              ["Seen", r.observedAt !== null ? when(r.observedAt) : null],
              ["Site", r.charger ? <PlaceLink id={r.charger} /> : null],
            ]}
          />
          <StationMap geohash={r.geohash} />
        </div>
      );
  }
}
