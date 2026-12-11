/**
 * The OpenFumes card, in a module of its own so a tab loads it (and the city
 * list it names places with) only when an OpenFumes record is in it
 * (LazyOpenFumesCard). It keeps thingCards' frame and pieces, so it reads as
 * one of them.
 */
import { MapPin } from "lucide-react";
import { Chip } from "@/components/ui/chip";
import { CardShell } from "@/components/search/cards";
import { Description, Footer, MetaLine, Picture, Title, type CardProps } from "@/components/search/thingCards";
import {
  OPENFUMES_BYLINE,
  OPENFUMES_KICKER,
  OpenFumesPeopleLine,
  OpenFumesPriceList,
  OpenFumesPumpWarnings,
  placedTitle,
  placeWords,
  pumpLinesOf,
  useOpenFumesCell,
} from "@/components/search/openFumesParts";
import { TranslateLine } from "@/components/share/TranslateLine";
import {
  claimOverdue,
  evidenceLabel,
  expiryWords,
  formatUsd,
  fuelLabel,
  reasonLabel,
  speedLabel,
} from "@/lib/openfumes";
import { reportRows, stationRows } from "@/lib/openfumesRows";
import { ago } from "@/lib/ago";

/**
 * An OpenFumes record, price and place first: a report's or a station's
 * prices under a title that says where ("Gas prices near Washington"), a
 * charger's price as its title; points and sats as the title, with the person
 * they went to by face and name; a station name and how it was seen. The
 * place is a line ("Near Washington"), the map is on the page, and the
 * station opens on OpenStreetMap from the card's corner. What backs each
 * price (a receipt, a photo) is the page's to say.
 */
export function OpenFumesCard(props: CardProps<"openfumes"> & { quoted?: boolean }) {
  const { event, thing, detail, quoted = false } = props;
  const r = detail.record;
  const now = Math.floor(Date.now() / 1000);
  const kicker = OPENFUMES_KICKER[r.type];
  const pumps = pumpLinesOf(r, now);
  const cell = useOpenFumesCell(r, event.pubkey, { ask: !quoted });
  // The place, unless the title already says it.
  const near = r.type === "report" || r.type === "station" ? null : placeWords(cell);
  const title = placedTitle(r, thing.title, cell);
  const place = near ? <MetaLine icon={MapPin} parts={[near.charAt(0).toUpperCase() + near.slice(1)]} /> : null;
  const meta = (parts: (string | null | false | undefined)[]) => <MetaLine parts={parts} />;
  const body = (() => {
    switch (r.type) {
      case "report":
        return <OpenFumesPriceList rows={reportRows(r)} max={4} testId={`openfumes-prices-${event.id}`} />;
      case "station":
        return <OpenFumesPriceList rows={stationRows(r, now)} max={4} testId={`openfumes-prices-${event.id}`} />;
      case "points":
        return r.reporter ? (
          <OpenFumesPeopleLine label="To" to={r.reporter} testId={`openfumes-people-${event.id}`} />
        ) : null;
      case "pledge":
        return r.note ? (
          <div>
            <Description event={event} text={r.note} />
            <TranslateLine text={r.note} />
          </div>
        ) : null;
      case "claim":
        return (
          <>
            {claimOverdue(r.createdAt, now) && (
              <div>
                <Chip size="sm" tone="warning">
                  Unpaid after 14 days
                </Chip>
              </div>
            )}
            <OpenFumesPeopleLine from={r.pledger} to={r.reporter} testId={`openfumes-people-${event.id}`} />
          </>
        );
      case "name":
      case "charging":
        return null;
      case "move":
        return (
          <OpenFumesPeopleLine
            label={r.direction === "to" ? "To" : "From"}
            to={r.other}
            testId={`openfumes-people-${event.id}`}
          />
        );
    }
  })();
  // One quiet line under the title: when the prices were seen, why the points, when the bounty ends.
  const sub = (() => {
    switch (r.type) {
      case "report":
        return meta([r.observedAt !== null && `Seen ${ago(r.observedAt)}`]);
      case "station":
        return null;
      case "points":
        return meta([r.reason && reasonLabel(r.reason), r.fuel && fuelLabel(r.fuel), r.cash && "Cash"]);
      case "pledge":
        return r.expiresAt !== null ? meta([expiryWords(r.expiresAt, now)]) : null;
      case "claim":
      case "move":
        return null;
      case "name":
        return meta(["Station name", ...r.evidence.map(evidenceLabel)]);
      case "charging":
        return meta([
          r.speed && speedLabel(r.speed),
          r.sessionFeeMills ? `${formatUsd(r.sessionFeeMills)} to start` : null,
          r.observedAt !== null && `Seen ${ago(r.observedAt)}`,
        ]);
    }
  })();
  return (
    <CardShell
      event={event}
      fill
      openInUrl={thing.link ?? undefined}
      openInLabel="Open map"
      openInHost="openstreetmap.org"
      openInTestId={`thing-link-${event.id}`}
      openInPlacement="footer"
      testId={`thing-card-${event.id}`}
    >
      <div className="flex h-full flex-col">
        <div className="flex items-start gap-3">
          <Picture src={null} icon={kicker.icon} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
              OpenFumes
            </p>
            <Title event={event} thing={title === thing.title ? thing : { ...thing, title }} clamp={2} />
            {sub}
            {place}
          </div>
        </div>
        {(body || pumps.length > 0) && (
          <div className="mt-2.5 space-y-2">
            {body}
            <OpenFumesPumpWarnings lines={pumps} testId={`openfumes-pump-${event.id}`} />
          </div>
        )}
        <Footer
          kicker={OPENFUMES_BYLINE[r.type]}
          author={props.author}
          score={props.score}
          at={event.created_at}
          linked={!!thing.link}
        />
      </div>
    </CardShell>
  );
}
