/**
 * The parts of an event or a poll being made (lib/making), for its card in the chat and its page at
 * /create: every field it has, and how it will look.
 */
import { useEffect, useId, useRef, type ReactNode } from "react";
import { CalendarDays, MapPin, Plus, X } from "lucide-react";
import { EventDateTile } from "@/components/share/EventDateTile";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  ANSWERS_MOST,
  closesOf,
  dayAt,
  isDay,
  myZone,
  whenOf,
  zoneName,
  type EventPlan,
  type MadeWords,
  type PollPlan,
} from "@/lib/making";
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

function EventFields({ plan, onChange }: { plan: EventPlan; onChange: Change }) {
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
    <>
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
                className="h-9 w-full rounded-md border border-input bg-transparent px-2 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm"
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
            className="max-h-60 bg-transparent shadow-sm [field-sizing:content]"
            value={plan.about ?? ""}
            onChange={(e) => put({ about: e.target.value })}
          />
        )}
      </Field>
    </>
  );
}

function PollFields({ plan, onChange }: { plan: PollPlan; onChange: Change }) {
  const closed = useRef(plan.closes);
  const put = (change: Partial<PollPlan>) => {
    const next = { ...plan, ...change };
    if (!next.closes) delete next.closes;
    if (!next.many) delete next.many;
    onChange({ makes: next });
  };
  const { options, closes } = plan;
  const answers = useRef<HTMLDivElement>(null);
  const added = useRef(false);
  // An answer just asked for is the next thing typed.
  useEffect(() => {
    if (!added.current) return;
    added.current = false;
    answers.current?.querySelectorAll("input")[options.length - 1]?.focus();
  }, [options.length]);
  const inAWeek = () => ({ date: dayAt(Date.now() / 1000 + WEEK, myZone()), time: "20:00", zone: myZone() });
  return (
    <>
      <div ref={answers} className="space-y-2">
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
            onClick={() => {
              added.current = true;
              put({ options: [...options, ""] });
            }}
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
    </>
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

/** All of it but its title or question, a field each. */
export function MadeDetails({
  words: { makes },
  onChange,
  roomy,
}: {
  words: MadeWords;
  onChange: Change;
  /** On a page of its own, and not on a card. */
  roomy?: boolean;
}) {
  return (
    <div
      // The browser's own parts (the calendar, the clock, the ticks) follow the theme too.
      className={cn(
        "dark:[color-scheme:dark]",
        roomy ? "space-y-4 [&_input:not([type=checkbox])]:h-11 [&_select]:h-11" : "space-y-3",
      )}
    >
      {makes.what === "event" ? (
        <EventFields plan={makes} onChange={onChange} />
      ) : (
        <PollFields plan={makes} onChange={onChange} />
      )}
    </div>
  );
}

/** The whole of it, its title or question first. */
export function MadeFields({ words, onChange }: { words: MadeWords; onChange: Change }) {
  return (
    <div className="space-y-3" data-testid="assistant-made-fields">
      {words.makes.what === "event" ? (
        <Field label="Title">
          {(id) => <Input id={id} value={words.text} onChange={(e) => onChange({ text: e.target.value })} />}
        </Field>
      ) : (
        <Field label="Question">
          {(id) => (
            <Textarea
              id={id}
              rows={2}
              className="max-h-60 [field-sizing:content]"
              value={words.text}
              onChange={(e) => onChange({ text: e.target.value })}
            />
          )}
        </Field>
      )}
      <MadeDetails words={words} onChange={onChange} />
    </div>
  );
}

/** As it will look. */
export const MadeLook = ({ words: { text, makes } }: { words: MadeWords }) =>
  makes.what === "event" ? <EventLook title={text} plan={makes} /> : <PollLook question={text} plan={makes} />;

/** What anyone can see of it once it is out, beside its words. */
export const madeSeen = ({ what }: MadeWords["makes"]) =>
  what === "event" ? "Anyone can see the time and place." : "Anyone can also see who voted for what.";
