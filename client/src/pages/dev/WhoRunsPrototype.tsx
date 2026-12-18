/**
 * /dev/who-runs — dev only (the route exists only under `import.meta.env.DEV`, like
 * /dev/renderers). PROTOTYPE, throwaway: see prototype/whoRuns/WhoRuns.tsx for the question.
 *
 * One variant of the "who is running this" marker at a time, shown in the three places a person
 * meets an AI here, side by side: the chat that adds to lists, the Observer's "Who prints", and a
 * saved key in the AI model settings. The chat is wired to the same marker for real (open it with
 * `?variant=` in the address); the other two are mock-ups, drawn to be looked at. The screens
 * themselves are not changed.
 *
 * Beneath them, The Observer's own page before a first print, as it is and with three things
 * proposed for someone meeting it for the first time (prototype/whoRuns/ObserverMock).
 */
import { useState } from "react";
import { ArrowUp } from "lucide-react";
import { useSearch } from "wouter";
import { BrainLogo } from "@/components/BrainLogo";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { ObserverPageMock } from "@/prototype/whoRuns/ObserverMock";
import {
  Identity,
  NAMES,
  PrototypeSwitcher,
  VARIANTS,
  WhoRuns,
  type Runner,
  type Variant,
} from "@/prototype/whoRuns/WhoRuns";

const PROVIDER = "OpenRouter";

function Frame({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</h2>
      <div className="flex-1 rounded-xl border border-border bg-background p-4 shadow-sm">{children}</div>
      <p className="text-xs text-slate-500 dark:text-slate-400">{note}</p>
    </section>
  );
}

/** The chat's header and the foot of its message box, as the drawer draws them. */
function ChatMock({ variant, name }: { variant: Variant; name: string }) {
  return (
    <div className="space-y-3">
      <header className="space-y-1 border-b border-border pb-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <BrainLogo size={18} /> {name}
          </h3>
          {variant === "C" && <Identity runner="you" />}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Adding to GitHub Accounts, Food and Drink Places and Books.
        </p>
        {variant !== "C" && <WhoRuns variant={variant} runner="you" provider={PROVIDER} />}
      </header>
      <p className="w-fit rounded-2xl bg-muted px-3 py-2 text-sm">Which account do you mean?</p>
      <div className="flex items-center gap-2 rounded-full border border-border px-3 py-1.5">
        <span className="flex-1 text-sm text-slate-400">Say what to add</span>
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-primary text-white">
          <ArrowUp className="h-4 w-4" />
        </span>
      </div>
      <p className="text-center text-[11px] text-slate-400">
        anthropic/claude-opus-5.5 · your saved {PROVIDER} key · Change
      </p>
      {(variant === "B" || variant === "D") && (
        <div className="pt-2">
          <p className="pb-1 text-[11px] uppercase tracking-wide text-slate-400">
            {variant === "D" ? "Pressing the line opens" : "Opened"}
          </p>
          <WhoRuns variant="B" runner="you" provider={PROVIDER} open />
        </div>
      )}
    </div>
  );
}

/** The Observer's "Who prints", with the marker following the choice. */
function WhoPrintsMock({ variant }: { variant: Variant }) {
  const [who, setWho] = useState<Runner>("assistant");
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">Your Observer prints at 7:00, every day.</p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Who prints</span>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={who}
          onValueChange={(v) => (v === "you" || v === "assistant") && setWho(v)}
          className="flex-wrap justify-start gap-1"
        >
          {(
            [
              ["you", "My devices"],
              ["assistant", "My Brainstorm Assistant"],
            ] as const
          ).map(([v, label]) => (
            <ToggleGroupItem
              key={v}
              value={v}
              className={cn(
                "h-8 gap-1.5 px-2.5 text-xs",
                "border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
                "data-[state=on]:border-brand-primary data-[state=on]:bg-brand-primary data-[state=on]:text-white",
              )}
            >
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <WhoRuns variant={variant} runner={who} provider={PROVIDER} open />
      <p className="text-xs text-slate-400">
        Today it says:{" "}
        {who === "assistant"
          ? "“It prints with keys you give it, even when your devices are off.”"
          : "“Keep this tab open.”"}
      </p>
    </div>
  );
}

/** A saved key in the AI model settings, and what giving it to the Assistant changes. */
function SettingsMock({ variant }: { variant: Variant }) {
  const [given, setGiven] = useState(true);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm">
          <span className="font-medium">{PROVIDER}</span>{" "}
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">…a1b2</span>
        </p>
        <Button size="sm" variant="outline" onClick={() => setGiven((g) => !g)}>
          {given ? "Take back" : "Give to Assistant"}
        </Button>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">Who can run an AI with this key:</p>
      <div className="grid gap-2">
        <WhoRuns variant={variant} runner="you" provider={PROVIDER} open />
        {given && <WhoRuns variant={variant} runner="assistant" provider={PROVIDER} open />}
      </div>
    </div>
  );
}

export default function WhoRunsPrototype() {
  const asked = new URLSearchParams(useSearch());
  const variant = VARIANTS.find((v) => v.id === asked.get("variant")?.toUpperCase())?.id ?? "A";
  const name = NAMES[Number(asked.get("name")) - 1] ?? "Brainstorm";
  const says = VARIANTS.find((v) => v.id === variant)!.says;
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 pb-28 pt-8">
      <header className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-amber-600">Prototype · not for merging</p>
        <h1 className="text-xl font-semibold">Who is running this AI?</h1>
        <p className="max-w-3xl text-sm text-slate-600 dark:text-slate-300">
          Three facts tell an AI running as you from one running as your Brainstorm Assistant: whose key pays, who
          signs, and whether it needs this tab open. Variant {variant}, <span className="font-medium">{says}</span>, in
          the three places a person meets one. Flip variants and names in the bar below.
        </p>
      </header>
      <div className="grid gap-6 lg:grid-cols-3">
        <Frame
          title="The chat that adds to lists"
          note="Always runs as you. Wired for real: open the chat with ?variant= in the address."
        >
          <ChatMock variant={variant} name={name} />
        </Frame>
        <Frame title="The Observer › Who prints" note="Mock-up. Press the choice: the marker follows it.">
          <WhoPrintsMock variant={variant} />
        </Frame>
        <Frame
          title="Settings › Assistants › AI model"
          note="Mock-up. Press the button: giving the key adds a second runner."
        >
          <SettingsMock variant={variant} />
        </Frame>
      </div>
      <section className="space-y-4 border-t border-border pt-6">
        <header className="space-y-1">
          <h2 className="text-lg font-semibold">The Observer, met for the first time</h2>
          <p className="max-w-3xl text-sm text-slate-600 dark:text-slate-300">
            The page before a first print, as it is and with three things proposed: <b>1</b> who runs it, beside the
            Print button; <b>2</b> a first-time state that shows what a paper is and how long it takes; <b>3</b> one
            plain sentence under the publish switch and on the locked schedule. The same whatever variant is chosen
            below. Nothing here prints or publishes.
          </p>
        </header>
        <div className="grid gap-6 lg:grid-cols-2">
          <Frame title="Today" note="Drawn from the real page. Print starts at once, with nothing said of who pays.">
            <ObserverPageMock proposed={false} />
          </Frame>
          <Frame
            title="Proposed"
            note="Mock-up. Flip the publish switch: the line and the sentence follow it. Press the line for the three rows."
          >
            <ObserverPageMock proposed />
          </Frame>
        </div>
      </section>
      <PrototypeSwitcher />
    </main>
  );
}
