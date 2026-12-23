/**
 * What the chat shows of an event or a poll it drafted (lib/assistant/making): as it will look, every
 * part of it changed by hand at Edit, and what still stands in the way of publishing it. Nothing is
 * published until the person presses Publish.
 */
import { useId, useRef, useState, type ReactNode } from "react";
import { CalendarDays, Globe, Loader2, MapPin, Plus, X } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { Voiced } from "@/components/items/assistant/Voiced";
import { EventDateTile } from "@/components/share/EventDateTile";
import { PollCard } from "@/components/share/PollCard";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { MadeDraft } from "@/lib/assistant";
import {
  ANSWERS_MOST,
  closesOf,
  dayAt,
  isDay,
  myZone,
  problemWith,
  whenOf,
  zoneName,
  type EventPlan,
  type MadeWords,
  type PollPlan,
} from "@/lib/making";
import { formatEventDate, parseCalendarEvent, timeThere } from "@/lib/calendarEvent";
import { POLL_KIND } from "@/lib/polls";
import { cn } from "@/lib/utils";

const WEEK = 7 * 86_400;

type Change = (change: Partial<MadeWords>) => void;

function Field({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

function Tick({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
      <input
        type="checkbox"
        className="h-4 w-4 shrink-0 accent-brand-primary"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

/** Every zone there is, the ones in use here first where the browser doesn't list them. */
function zones(also: string[]): string[] {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return [...new Set([...also, ...all])].sort();
}

function EventFields({ title, plan, onChange }: { title: string; plan: EventPlan; onChange: Change }) {
  // Its times, for when all day is changed back.
  const times = useRef({ time: "19:00", endTime: undefined as string | undefined });
  const put = (change: Partial<EventPlan>) => {
    // What is emptied is let go of, but for its times: one being typed is empty on the way.
    const next = { ...plan, ...change };
    for (const key of ["endDate", "endTime", "place", "about"] as const) if (!next[key]) delete next[key];
    if (next.time === undefined) delete next.time;
    onChange({ makes: next });
  };
  const timed = plan.time !== undefined;
  return (
    <div className="space-y-3" data-testid="assistant-made-fields">
      <Field label="Title">
        {(id) => <Input id={id} value={title} onChange={(e) => onChange({ text: e.target.value })} />}
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Day">
          {(id) => <Input id={id} type="date" value={plan.date} onChange={(e) => put({ date: e.target.value })} />}
        </Field>
        <Field label="Last day, if later">
          {(id) => (
            <Input
              id={id}
              type="date"
              min={plan.date}
              value={plan.endDate ?? ""}
              onChange={(e) => put({ endDate: e.target.value })}
            />
          )}
        </Field>
      </div>
      <Tick
        label="All day"
        checked={!timed}
        onChange={(on) => {
          if (on) times.current = { time: plan.time || times.current.time, endTime: plan.endTime };
          put(on ? { time: undefined, endTime: undefined } : times.current);
        }}
      />
      {timed && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Starts">
              {(id) => <Input id={id} type="time" value={plan.time} onChange={(e) => put({ time: e.target.value })} />}
            </Field>
            <Field label="Ends, if you know">
              {(id) => (
                <Input
                  id={id}
                  type="time"
                  value={plan.endTime ?? ""}
                  onChange={(e) => put({ endTime: e.target.value })}
                />
              )}
            </Field>
          </div>
          <Field label="Time zone">
            {(id) => (
              <select
                id={id}
                value={plan.zone}
                onChange={(e) => put({ zone: e.target.value })}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm"
              >
                {zones([plan.zone, myZone()]).map((zone) => (
                  <option key={zone} value={zone}>
                    {zone === myZone() ? `${zoneName(zone)} (yours)` : zone.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </>
      )}
      <Field label="Place, or a link to join">
        {(id) => <Input id={id} value={plan.place ?? ""} onChange={(e) => put({ place: e.target.value })} />}
      </Field>
      <Field label="About it">
        {(id) => (
          <Textarea
            id={id}
            rows={3}
            className="max-h-60 [field-sizing:content]"
            value={plan.about ?? ""}
            onChange={(e) => put({ about: e.target.value })}
          />
        )}
      </Field>
    </div>
  );
}

function PollFields({ question, plan, onChange }: { question: string; plan: PollPlan; onChange: Change }) {
  const closed = useRef(plan.closes);
  const put = (change: Partial<PollPlan>) => {
    const next = { ...plan, ...change };
    if (!next.closes) delete next.closes;
    if (!next.many) delete next.many;
    onChange({ makes: next });
  };
  const { options, closes } = plan;
  const inAWeek = () => ({ date: dayAt(Date.now() / 1000 + WEEK, myZone()), time: "20:00", zone: myZone() });
  return (
    <div className="space-y-3" data-testid="assistant-made-fields">
      <Field label="Question">
        {(id) => (
          <Textarea
            id={id}
            rows={2}
            className="max-h-60 [field-sizing:content]"
            value={question}
            onChange={(e) => onChange({ text: e.target.value })}
          />
        )}
      </Field>
      <div className="space-y-2">
        {options.map((answer, i) => (
          <div key={i} className="flex items-center gap-1">
            <Input
              value={answer}
              aria-label={`Answer ${i + 1}`}
              placeholder={`Answer ${i + 1}`}
              onChange={(e) => put({ options: options.map((was, at) => (at === i ? e.target.value : was)) })}
            />
            {options.length > 2 && (
              <button
                type="button"
                onClick={() => put({ options: options.filter((_, at) => at !== i) })}
                aria-label={`Take out answer ${i + 1}`}
                title="Take it out"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            )}
          </div>
        ))}
        {options.length < ANSWERS_MOST && (
          <button
            type="button"
            onClick={() => put({ options: [...options, ""] })}
            className="flex min-h-9 items-center gap-1 text-sm font-medium text-brand-link hover:underline"
          >
            <Plus className="h-4 w-4" aria-hidden /> Add an answer
          </button>
        )}
      </div>
      <div>
        <Tick label="People can pick more than one" checked={!!plan.many} onChange={(many) => put({ many })} />
        <Tick
          label="Stays open"
          checked={!closes}
          onChange={(open) => {
            if (open) closed.current = closes;
            put({ closes: open ? undefined : (closed.current ?? inAWeek()) });
          }}
        />
      </div>
      {closes && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Closes on">
            {(id) => (
              <Input
                id={id}
                type="date"
                value={closes.date}
                onChange={(e) => put({ closes: { ...closes, date: e.target.value } })}
              />
            )}
          </Field>
          <Field label="At">
            {(id) => (
              <Input
                id={id}
                type="time"
                value={closes.time}
                onChange={(e) => put({ closes: { ...closes, time: e.target.value } })}
              />
            )}
          </Field>
        </div>
      )}
    </div>
  );
}

function EventLook({ title, plan }: { title: string; plan: EventPlan }) {
  const { when, yours } = whenOf(plan, myZone());
  const line = "mt-1.5 flex items-start gap-1.5 text-sm text-slate-600 dark:text-slate-300";
  return (
    <div className="flex gap-3">
      {/* The day it is there, whatever day that is here. */}
      <EventDateTile startSec={isDay(plan.date) ? Date.parse(`${plan.date}T12:00:00`) / 1000 : 0} />
      <div className="min-w-0 flex-1">
        <p className="break-words text-[15px] font-semibold leading-snug text-slate-900 dark:text-slate-100">{title}</p>
        {when && (
          <p className={line}>
            <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              {when}
              {/* Whose clock it is on is said even where it is the reader's: a wrong one is seen. */}
              {!yours && plan.time && `, ${zoneName(plan.zone)} time`}
              {yours && <span className="block text-xs text-slate-500 dark:text-slate-400">{yours}</span>}
            </span>
          </p>
        )}
        {plan.place && (
          <p className={line}>
            <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">{plan.place}</span>
          </p>
        )}
        {plan.about && (
          <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700 dark:text-slate-200">
            {plan.about}
          </p>
        )}
      </div>
    </div>
  );
}

function PollLook({ question, plan }: { question: string; plan: PollPlan }) {
  return (
    <>
      <p className="whitespace-pre-wrap break-words text-[15px] font-semibold leading-snug text-slate-900 dark:text-slate-100">
        {question}
      </p>
      <ul className="mt-2.5 space-y-2">
        {plan.options
          .filter((answer) => answer.trim())
          .map((answer, i) => (
            <li
              key={i}
              className="flex items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-800 dark:border-slate-800 dark:text-slate-100"
            >
              <span
                className={cn(
                  "h-4 w-4 shrink-0 border border-slate-300 dark:border-slate-600",
                  plan.many ? "rounded" : "rounded-full",
                )}
                aria-hidden
              />
              <span className="min-w-0 break-words">{answer}</span>
            </li>
          ))}
      </ul>
      <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
        {[plan.many ? "Pick any" : "Pick one", closesOf(plan, myZone())].filter(Boolean).join(" · ")}
      </p>
    </>
  );
}

/** One that is out: a poll as it is voted on, an event with when and where it is. */
export function PublishedMade({ event }: { event: NostrEvent }) {
  if (event.kind === POLL_KIND)
    return (
      <>
        <p className="whitespace-pre-wrap break-words text-[15px] font-semibold leading-snug text-slate-900 dark:text-slate-100">
          {event.content}
        </p>
        <PollCard event={event} />
      </>
    );
  const { title, startSec, isDateOnly, location } = parseCalendarEvent(event);
  const there = isDateOnly ? null : timeThere(startSec, event.tags.find((t) => t[0] === "start_tzid")?.[1]);
  return (
    <div className="flex items-center gap-3">
      <EventDateTile startSec={startSec} />
      <div className="min-w-0 flex-1">
        <p className="break-words text-[15px] font-semibold leading-snug text-slate-900 dark:text-slate-100">{title}</p>
        <p className="mt-0.5 break-words text-sm text-slate-600 dark:text-slate-300">
          {formatEventDate(startSec, isDateOnly)}
        </p>
        {there && <p className="text-xs text-slate-500 dark:text-slate-400">{there}</p>}
        {location && <p className="mt-0.5 break-words text-sm text-slate-600 dark:text-slate-300">{location}</p>}
      </div>
    </div>
  );
}

export function MadeCard({
  draft,
  publishing,
  onPublish,
  onDiscard,
  onChange,
}: {
  draft: MadeDraft;
  /** What is being signed in the conversation, by its key. */
  publishing: string | null;
  onPublish: () => void;
  onDiscard: () => void;
  onChange: Change;
}) {
  const [editing, setEditing] = useState(false);
  const { text, makes } = draft;
  const going = publishing === draft.key;
  const typing = editing && !going;
  const why = problemWith(draft, Date.now() / 1000);
  return (
    <Card className="overflow-hidden rounded-2xl" data-draft={draft.key} data-testid="assistant-made-draft">
      <p className="px-3.5 pt-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
        {makes.what === "event" ? "Event" : "Poll"}, not published yet
      </p>
      <div className="px-3.5 py-3">
        {makes.what === "event" ? (
          typing ? (
            <EventFields title={text} plan={makes} onChange={onChange} />
          ) : (
            <EventLook title={text} plan={makes} />
          )
        ) : typing ? (
          <PollFields question={text} plan={makes} onChange={onChange} />
        ) : (
          <PollLook question={text} plan={makes} />
        )}
      </div>
      <div className="border-t border-border px-3.5 py-2.5">
        <Voiced by={draft} />
        <p className="flex items-start gap-1.5 py-1 text-xs text-slate-600 dark:text-slate-300">
          <Globe className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>
            Public, under your name.{" "}
            {makes.what === "event"
              ? "Anyone can see the time and place."
              : "Votes are public too: anyone can see who picked what."}
          </span>
        </p>
        {why && (
          <p role="status" className="py-1 text-xs font-medium text-amber-700 dark:text-amber-400">
            {why}
          </p>
        )}
        <div className="mt-1.5 flex items-center gap-2">
          <Button
            size="sm"
            onClick={onPublish}
            disabled={!!why || publishing !== null}
            data-testid="assistant-made-publish"
          >
            {going ? (
              <>
                <Loader2 className="animate-spin" /> Publishing…
              </>
            ) : (
              "Publish"
            )}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setEditing(!editing)}
            disabled={going}
            data-testid="assistant-made-edit"
          >
            {editing ? "Done" : "Edit"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto text-slate-600 dark:text-slate-300"
            onClick={onDiscard}
            disabled={publishing !== null}
            data-testid="assistant-made-discard"
          >
            Discard
          </Button>
        </div>
      </div>
    </Card>
  );
}
