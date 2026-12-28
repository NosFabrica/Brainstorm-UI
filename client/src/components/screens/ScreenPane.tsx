/**
 * A screen the chat built, as it is used: what it shows, its controls, running it again, its
 * program, and keeping it. The same in the conversation and on its own page (pages/ScreensPage).
 * Running it asks no model: it is the kept program, run in its sandbox (services/assistant/screens).
 */
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Bookmark, Check, Code2, Loader2, RefreshCw, Square } from "lucide-react";
import { CodeBlock } from "@/components/CodeBlock";
import { ScreenActsHeld, type ScreenActs } from "@/components/acts/ScreenActs";
import { ScreenBlocks } from "@/components/screens/ScreenBlocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { keepScreen, useKeptScreens } from "@/lib/assistant/screens/kept";
import type { ControlValue, ControlValues } from "@/lib/assistant/screens/program";
import { ProgramFailed, type ScreenSource } from "@/lib/assistant/screens/screens";
import { valuesOf, type Control, type ScreenRun } from "@/lib/assistant/screens/view";
import { runScreen } from "@/services/assistant/screens";

function ControlField({
  control,
  value,
  onChange,
}: {
  control: Control;
  value: ControlValue;
  onChange: (value: ControlValue) => void;
}) {
  const id = `screen-control-${control.name}`;
  if (control.type === "toggle")
    return (
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={id}>{control.label}</Label>
        <Switch id={id} checked={value === true} onCheckedChange={onChange} />
      </div>
    );
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between gap-3">
        <Label htmlFor={id}>{control.label}</Label>
        {control.type === "number" && <span className="text-xs tabular-nums text-slate-500">{value}</span>}
      </div>
      {control.type === "number" ? (
        <Slider
          id={id}
          aria-label={control.label}
          min={control.min}
          max={control.max}
          step={control.step}
          value={[Number(value)]}
          onValueChange={([v]) => onChange(v)}
        />
      ) : control.type === "choice" ? (
        <Select value={String(value)} onValueChange={onChange}>
          <SelectTrigger id={id}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {control.options.map((o) => (
              <SelectItem key={o} value={o}>
                {o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Input id={id} value={String(value)} maxLength={200} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}

const same = (a: ControlValues, b: ControlValues) =>
  JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

export function ScreenPane({
  me,
  screen,
  run,
  onRan,
  onOpen,
  acts,
  settled,
  autoRun = false,
  aside,
}: {
  me: string;
  screen: ScreenSource;
  /** What it last showed, where that is in hand. */
  run: ScreenRun | null;
  /** Run again, with what its controls were set to then. */
  onRan: (run: ScreenRun, values: ControlValues) => void;
  onOpen?: (e: MouseEvent) => void;
  /** What was done from its buttons, and how one is pressed (components/acts/ScreenActs). Without it, it offers none. */
  acts?: ScreenActs;
  /** Whether what was done is drawn with it. */
  settled?: boolean;
  /** Run as it is opened, where there is nothing of it to show. */
  autoRun?: boolean;
  /** More to do with it, at the end of its buttons. */
  aside?: ReactNode;
}) {
  const [set, setSet] = useState<ControlValues>({});
  const [running, setRunning] = useState<AbortController | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState(false);
  /** The controls of a program that failed before it ever showed any: a value may be why, and has to be changeable. */
  const [failed, setFailed] = useState<Control[]>([]);
  const kept = useKeptScreens(me).find((s) => s.id === screen.id);
  const values = { ...screen.values, ...set };
  const controls = run?.controls.length ? run.controls : failed;
  const isKept = !!kept && kept.code === screen.code && same(kept.values, screen.values);

  // Off screen, a run is stopped: nobody is waiting on it.
  const live = useRef<AbortController | null>(null);
  useEffect(() => () => live.current?.abort(), []);

  const again = async () => {
    live.current?.abort();
    const stop = new AbortController();
    live.current = stop;
    setRunning(stop);
    setError(null);
    const ranWith = set;
    try {
      // eslint-disable-next-line no-restricted-syntax -- relay probe: a press of Run; its reads are asked once (services/assistant/screens)
      const ran = await runScreen({ code: screen.code, values }, me, stop.signal);
      if (stop.signal.aborted) return;
      setFailed([]);
      // What was changed while it ran is still to be run.
      setSet((now) => Object.fromEntries(Object.entries(now).filter(([name, value]) => value !== ranWith[name])));
      onRan(ran, valuesOf(ran.controls));
    } catch (e) {
      if (stop.signal.aborted) return;
      setError(e instanceof Error ? e.message : String(e));
      if (e instanceof ProgramFailed) setFailed(e.controls);
    } finally {
      if (live.current === stop) setRunning(null);
    }
  };
  const first = useRef(autoRun && !run);
  useEffect(() => {
    if (!first.current) return;
    first.current = false;
    void again();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as it is opened
  }, []);

  const keep = () => {
    const kept = keepScreen(me, screen);
    setError("problem" in kept ? kept.problem : null);
  };

  return (
    <div className="space-y-4" data-testid="screen-pane">
      {!!controls.length && (
        <div className="space-y-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50" data-testid="screen-controls">
          {controls.map((c) => (
            <ControlField
              key={c.name}
              control={c}
              value={values[c.name] ?? c.value}
              onChange={(v) => setSet((was) => ({ ...was, [c.name]: v }))}
            />
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {running ? (
          <Button size="sm" variant="outline" onClick={() => running.abort()} data-testid="screen-stop">
            <Square className="mr-1.5 h-3 w-3 fill-current" aria-hidden /> Stop
          </Button>
        ) : (
          <Button
            size="sm"
            variant={Object.keys(set).length || !run ? "primary" : "outline"}
            onClick={() => void again()}
            data-testid="screen-run"
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden /> {run ? "Run again" : "Run"}
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={keep} disabled={isKept || !!running} data-testid="screen-keep">
          {isKept ? (
            <>
              <Check className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Kept
            </>
          ) : (
            <>
              <Bookmark className="mr-1.5 h-3.5 w-3.5" aria-hidden /> {kept ? "Keep changes" : "Keep"}
            </>
          )}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setCode((was) => !was)}
          aria-expanded={code}
          data-testid="screen-code"
        >
          <Code2 className="mr-1.5 h-3.5 w-3.5" aria-hidden /> {code ? "Hide code" : "Code"}
        </Button>
        {aside}
      </div>
      {running && (
        <p className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Reading Nostr…
        </p>
      )}
      {error && (
        <p className="text-sm text-red-600 dark:text-red-400" role="alert" data-testid="screen-error">
          {error}
        </p>
      )}
      {code && <CodeBlock code={screen.code} testId="screen" />}
      {run && !run.blocks.length && (
        <p className="text-sm text-slate-500 dark:text-slate-400">It ran but found nothing to show.</p>
      )}
      <ScreenActsHeld screen={screen.id} acts={acts} settled={settled} onOpen={onOpen}>
        {run && <ScreenBlocks key={run.at} run={run} onOpen={onOpen} />}
      </ScreenActsHeld>
    </div>
  );
}
