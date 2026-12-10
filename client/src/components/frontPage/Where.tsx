import { useEffect, useId, useRef, useState } from "react";
import { Loader2, Lock, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Shown } from "@/components/frontPage/Shown";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { PLACE_MATCHES, type ObserverPlace } from "@/lib/frontPage/place";
import { searchPlaces } from "@/services/observerPlace";
import { cn } from "@/lib/utils";

type Search =
  { state: "idle" } | { state: "searching" } | { state: "found"; places: ObserverPlace[] } | { state: "failed" };

/**
 * Where the reader is, for their paper's weather: the schedule's `place` (lib/frontPage/
 * observerSchedule), set as the reference app sets it. The reader types a city, asks for the
 * search, and picks one match; what they typed goes to Open-Meteo only when they ask, and
 * the field says so. Units follow the country and can be changed. A place the schedule holds
 * shows with Change and Remove.
 *
 * `schedule`: whether the schedule can be read and so edited (`readable`: one that is, or
 * none yet), is still locked, or can't be said (loading, or a read that failed).
 */
export function Where({
  place,
  schedule,
  saving,
  error,
  onChoose,
  weatherShown = false,
  onShowWeather,
  onUnlock,
}: {
  place: ObserverPlace | null;
  schedule: "readable" | "locked" | "unknown";
  /** A choice is on its way to the schedule: the controls hold. */
  saving: boolean;
  /** The schedule didn't take the last choice. */
  error: string | null;
  /** A place to save, units included; null for none. */
  onChoose: (place: ObserverPlace | null) => void;
  /** Whether the forecast goes into the paper the reader publishes; private until they say so. */
  weatherShown?: boolean;
  /** The reader's choice of that, to save. */
  onShowWeather?: (shown: boolean) => void;
  /** Open a locked schedule from here, as the Delivery card's Unlock does. */
  onUnlock?: () => void;
}) {
  const [changing, setChanging] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<Search>({ state: "idle" });
  const unitsId = useId();
  // A search still out when the reader asks again, picks, or leaves: its answer is dropped.
  const asked = useRef<AbortController | null>(null);
  useEffect(() => () => asked.current?.abort(), []);

  const ask = (event: React.FormEvent) => {
    event.preventDefault();
    const typed = query.trim();
    if (!typed) return;
    asked.current?.abort();
    const controller = new AbortController();
    asked.current = controller;
    setSearch({ state: "searching" });
    searchPlaces(typed, controller.signal).then(
      (places) => {
        if (!controller.signal.aborted) setSearch({ state: "found", places: places.slice(0, PLACE_MATCHES) });
      },
      () => {
        if (!controller.signal.aborted) setSearch({ state: "failed" });
      },
    );
  };
  const done = () => {
    asked.current?.abort();
    setChanging(false);
    setQuery("");
    setSearch({ state: "idle" });
  };
  const pick = (picked: ObserverPlace) => {
    done();
    onChoose(picked);
  };

  const effect = (
    <p className="text-xs text-muted-foreground" data-testid="front-page-where-effect">
      Papers you print here carry the forecast for your place under their name. When a print starts, its position, to
      about a kilometre, goes from your browser to Open-Meteo. Private, the forecast is left out of the paper you
      publish and is read on this device only.
    </p>
  );

  if (schedule !== "readable") {
    return (
      <div className="space-y-2" data-testid="front-page-where">
        {schedule === "locked" ? (
          <div className="space-y-2" data-testid="front-page-where-locked">
            <p className="text-sm text-muted-foreground">Where you are is locked with your schedule.</p>
            {onUnlock && (
              <Button size="sm" variant="secondary" onClick={onUnlock} aria-label="Unlock to edit where you are">
                <Lock /> Unlock to edit
              </Button>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground" data-testid="front-page-where-unknown">
            Where you are shows here once your schedule has been read.
          </p>
        )}
      </div>
    );
  }

  const searching = search.state === "searching";
  return (
    <div className="space-y-2" data-testid="front-page-where">
      {place && (
        <div className="space-y-2">
          <p
            className="flex items-start gap-1.5 text-sm font-medium text-foreground"
            data-testid="front-page-where-place"
          >
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 break-words">{place.name}</span>
          </p>
          <div className="flex items-center justify-between gap-2">
            <span id={unitsId} className="text-xs font-medium text-muted-foreground">
              Temperature
            </span>
            <ToggleGroup
              type="single"
              value={place.fahrenheit ? "us" : "metric"}
              onValueChange={(v) => {
                if (v && (v === "us") !== place.fahrenheit) onChoose({ ...place, fahrenheit: v === "us" });
              }}
              disabled={saving}
              aria-labelledby={unitsId}
              className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
            >
              {(
                [
                  ["metric", "°C"],
                  ["us", "°F"],
                ] as const
              ).map(([value, label]) => (
                <ToggleGroupItem
                  key={value}
                  value={value}
                  className={cn(
                    "h-auto rounded-md px-3 py-1.5 text-sm font-normal transition-colors disabled:opacity-60",
                    "text-muted-foreground hover:bg-transparent hover:text-foreground",
                    "data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm",
                  )}
                  data-testid={`front-page-where-units-${value}`}
                >
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          {onShowWeather && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">Forecast</span>
              <Shown section="weather" shown={weatherShown} disabled={saving} onChange={onShowWeather} />
            </div>
          )}
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => (changing ? done() : setChanging(true))}
              disabled={saving}
              aria-expanded={changing}
              data-testid="front-page-where-change"
            >
              Change
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                done();
                onChoose(null);
              }}
              disabled={saving}
              data-testid="front-page-where-remove"
            >
              Remove
            </Button>
          </div>
        </div>
      )}
      {(!place || changing) && (
        <>
          {!place && (
            <p className="text-sm text-muted-foreground">Say where you are, and your paper can carry your weather.</p>
          )}
          <form className="flex gap-2" onSubmit={ask} data-testid="front-page-where-form">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="City"
              aria-label="City"
              autoComplete="off"
              enterKeyHint="search"
              disabled={saving}
              className="h-9 min-w-0 flex-1"
              data-testid="front-page-where-input"
            />
            <Button type="submit" size="sm" className="h-9 shrink-0" disabled={saving || searching || !query.trim()}>
              {searching && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              Search
            </Button>
          </form>
          <p className="text-xs text-muted-foreground" data-testid="front-page-where-sent">
            Searching sends what you type from your browser to Open-Meteo, the weather service that finds the place.
          </p>
          <div aria-live="polite">
            {search.state === "found" &&
              (search.places.length ? (
                <ul aria-label="Places" className="divide-y divide-border rounded-lg border border-border">
                  {search.places.map((found, i) => (
                    <li key={`${found.name}-${found.latitude}-${found.longitude}-${i}`}>
                      <button
                        type="button"
                        className="w-full px-3 py-2 text-left text-sm text-foreground hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                        onClick={() => pick(found)}
                      >
                        {found.name}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground" data-testid="front-page-where-none">
                  No place found by that name.
                </p>
              ))}
            {search.state === "failed" && (
              <p className="text-sm text-muted-foreground" data-testid="front-page-where-failed">
                The search didn't answer. Try again in a moment.
              </p>
            )}
          </div>
        </>
      )}
      {saving && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="front-page-where-saving">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> Saving for your other apps…
        </p>
      )}
      {!saving && error && (
        <p className="text-xs text-amber-700 dark:text-amber-400" role="alert" data-testid="front-page-where-error">
          Not saved: {error}
        </p>
      )}
      {effect}
    </div>
  );
}
