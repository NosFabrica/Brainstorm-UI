/**
 * A food and drink place before it is listed, as the card the assistant hands
 * over in its conversation (ADR 0007, tier three): the place's page in small,
 * the shape a reader knows from a maps app. The map, with the pin where the
 * map has it; the name and what it is; open or closed now; what was said of
 * it; where it is, how to call it, its website; the week, a tap away.
 *
 * Only what the item itself says. Its page has more once it is published,
 * and none of that exists yet: who recommends it, its reviews, what is near.
 * The pieces are the page's own (PlaceView), so a place reads the same here
 * and there. Nothing here acts on the item: the map can be moved and the
 * website opened, to look before publishing.
 *
 * What it asks of anyone else: the map's tiles, as the place page's map does,
 * and the website's picture through our own origin. The website itself is
 * contacted only when its link is pressed.
 */
import { useEffect, useState } from "react";
import { Bitcoin, Clock, ExternalLink, Globe, MapPin, Phone } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { PlaceMap } from "@/components/items/PlaceMap";
import {
  Address,
  HoursBlock,
  LogoTile,
  Row,
  bitcoinWords,
  categoryIcon,
  countryName,
  hostOf,
} from "@/components/items/PlaceView";
import { openingLine, placeOf } from "@/components/items/place";
import { EmojiText } from "@/components/ui/custom-emoji";
import { useSiteCard } from "@/hooks/useSiteCard";
import type { ResolvedConcept } from "@/lib/conceptResolution";
import { contactHref } from "@/lib/contactHref";
import { httpUrl } from "@/lib/dlistFields";
import { parseOpeningHours } from "@/lib/openingHours";
import { addressLine, addressLines, categoryWords, directionsUrl, placeLocalMinutes } from "@/lib/placeLinks";

/** How long an address typed by hand has to rest before it is asked after. */
const SETTLE_MS = 600;

/** The value once it has stopped changing; the first one at once. */
function useSettled<T>(value: T): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

export default function PlaceDraft({ event, resolved }: { event: NostrEvent; resolved: ResolvedConcept }) {
  const place = placeOf(event, resolved.governing);
  const website = httpUrl(place?.website ?? null);
  // The site's own picture is asked for through our link-preview origin, and only once the address
  // has stopped changing: typed by hand, each letter is another address, some of them someone else's.
  const site = useSiteCard(useSettled(website));
  const ownPicture = useSettled(httpUrl(place?.image ?? null));
  if (!place) return null;

  const kind = [categoryWords(place.category), categoryWords(place.cuisine)].filter(Boolean).join(" · ");
  const Mark = categoryIcon(place.category);
  const lon = Number(place.lon);
  const coords =
    place.lat && Number.isFinite(Number(place.lat)) && Number.isFinite(lon) ? { lat: Number(place.lat), lon } : null;
  const now = new Date();
  const week = parseOpeningHours(place.hours);
  const today = week && Number.isFinite(lon) ? placeLocalMinutes(lon, now).day : null;
  const status = openingLine(place, now);
  const bitcoin = bitcoinWords(place.bitcoin);
  const call = contactHref(place.phone);
  const address = addressLine(place);
  const country = countryName(place.country);
  // The map's record carries the map's licence; a place drafted from what was said of it carries neither.
  const fromTheMap = !!place.license || place.source === "openstreetmap" || place.source === "btcmap";
  // The place's own picture when the item has one, else its website's.
  const photo = ownPicture ?? site?.image ?? null;

  return (
    <div className="space-y-3" data-testid="place-draft">
      {coords && <PlaceMap lat={coords.lat} lon={coords.lon} name={place.name} hero />}

      <div>
        <div className="flex items-start gap-3">
          <h3
            className="min-w-0 flex-1 break-words text-lg font-bold leading-tight tracking-tight text-slate-900 dark:text-slate-100"
            style={{ fontFamily: "var(--font-display)" }}
            data-testid="place-draft-name"
          >
            <EmojiText text={place.name} tags={event} />
          </h3>
          {photo && <LogoTile src={photo} />}
        </div>
        {kind && (
          <p
            className="mt-0.5 inline-flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300"
            data-testid="place-draft-kind"
          >
            <Mark className="h-4 w-4 text-slate-400" aria-hidden />
            {kind}
          </p>
        )}
        {status && (
          <p
            className={`mt-1 flex items-center gap-1.5 text-sm font-semibold ${status.open ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300"}`}
            title="In the place's local time, estimated from where it is"
            data-testid="place-open-status"
          >
            <Clock className="h-3.5 w-3.5" aria-hidden />
            {status.text}
          </p>
        )}
      </div>

      {place.description && (
        <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
          <EmojiText text={place.description} tags={event} />
        </p>
      )}

      <dl className="space-y-0.5">
        {place.address && address ? (
          <Row icon={MapPin} label="Address" testId="place-address">
            <Address
              lines={addressLines(place) ?? []}
              country={country && !address.includes(country) ? country : null}
              href={directionsUrl(place)}
            />
          </Row>
        ) : (
          (address || country) && (
            <Row icon={MapPin} label="Where" testId="place-address">
              {[address, country].filter(Boolean).join(", ")}
            </Row>
          )
        )}
        {place.phone && (
          <Row icon={Phone} label="Phone" testId="place-phone">
            {call ? (
              <a href={call} className="hover:text-brand-link">
                {place.phone}
              </a>
            ) : (
              place.phone
            )}
          </Row>
        )}
        {website && (
          <Row icon={Globe} label="Website" testId="place-website">
            <a
              href={website}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex items-center gap-1.5 hover:text-brand-link"
            >
              {hostOf(website)} <ExternalLink className="h-3 w-3 opacity-60" aria-hidden />
            </a>
          </Row>
        )}
        {bitcoin != null && (
          <Row icon={Bitcoin} label="Payment" testId="place-bitcoin">
            Accepts Bitcoin{bitcoin ? ` · ${bitcoin}` : ""}
          </Row>
        )}
      </dl>

      {/* Open or closed is said above; the week is a tap away, as a maps app keeps it. */}
      {week && today && (
        <details className="text-sm" data-testid="place-draft-week">
          <summary className="cursor-pointer text-xs text-brand-link hover:underline">See the week's hours</summary>
          <div className="pt-2">
            <HoursBlock week={week} today={today} />
          </div>
        </details>
      )}

      <p className="text-[11px] text-slate-400 dark:text-slate-500" data-testid="place-draft-attribution">
        {fromTheMap
          ? "Data © OpenStreetMap contributors, Open Database License."
          : "This place isn't on OpenStreetMap. What is here is what was said of it."}
      </p>
    </div>
  );
}
