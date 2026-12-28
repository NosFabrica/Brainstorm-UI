/**
 * Settings > Trust Perspective, for an Account whose Policy includes score
 * tuning: which algorithm scores its network, and its own weights. Every
 * label, explanation and range comes from the server.
 */
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AlgorithmChoice, WeightParam } from "@/services/api/graperank";

type Weights = Record<string, number>;

function asText(params: WeightParam[], values: Weights): Record<string, string> {
  return Object.fromEntries(params.map((p) => [p.name, values[p.name] === undefined ? "" : String(values[p.name])]));
}

export function CustomWeightsEditor({
  params,
  defaults,
  saved,
  saving,
  errors,
  onSave,
}: {
  params: WeightParam[];
  defaults: Weights;
  saved: Weights | null;
  saving: boolean;
  /** The server's reason for each weight it refused. */
  errors?: Record<string, string>;
  onSave: (weights: Weights) => void;
}) {
  const [values, setValues] = useState(() => asText(params, saved ?? defaults));
  const [missing, setMissing] = useState<Record<string, string>>({});
  const shown = { ...errors, ...missing };

  function save() {
    const empty = params.filter((p) => values[p.name].trim() === "" || Number.isNaN(Number(values[p.name])));
    setMissing(Object.fromEntries(empty.map((p) => [p.name, "Enter a number"])));
    if (empty.length > 0) return;
    onSave(Object.fromEntries(params.map((p) => [p.name, Number(values[p.name])])));
  }

  return (
    <div className="space-y-4" data-testid="custom-weights-editor">
      {params.map((param) => (
        <div key={param.name}>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor={`weight-${param.name}`} className="text-sm font-semibold">
              {param.label}
            </Label>
            <Input
              id={`weight-${param.name}`}
              type="number"
              inputMode="decimal"
              step="0.01"
              min={param.min}
              max={param.max}
              value={values[param.name]}
              onChange={(e) => {
                const next = e.target.value;
                setValues((v) => ({ ...v, [param.name]: next }));
              }}
              className="h-8 w-24 text-right"
              data-testid={`weight-${param.name}`}
            />
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {param.explanation}{" "}
            <span className="whitespace-nowrap text-slate-400 dark:text-slate-500">
              ({param.min} to {param.max})
            </span>
          </p>
          {shown[param.name] && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400" data-testid={`weight-error-${param.name}`}>
              {shown[param.name]}
            </p>
          )}
        </div>
      ))}
      <div className="flex items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={saving}
          onClick={() => {
            setValues(asText(params, defaults));
            setMissing({});
          }}
          data-testid="button-weights-reset"
        >
          Reset to defaults
        </Button>
        <Button type="button" size="sm" disabled={saving} onClick={save} data-testid="button-weights-save">
          {saving && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
          Save weights
        </Button>
      </div>
    </div>
  );
}

export function AlgorithmPicker({
  algorithms,
  current,
  pending,
  onPick,
}: {
  algorithms: AlgorithmChoice[];
  current: string;
  pending: boolean;
  onPick: (name: string) => void;
}) {
  if (algorithms.length < 2) return null;
  return (
    <div className="space-y-2" data-testid="algorithm-picker">
      <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">Algorithm</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {algorithms.map((algorithm) => {
          const active = algorithm.name === current;
          return (
            <button
              key={algorithm.name}
              type="button"
              aria-pressed={active}
              disabled={pending}
              onClick={() => {
                if (!active) onPick(algorithm.name);
              }}
              className={
                "cursor-pointer rounded-xl border px-3 py-2.5 text-left transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-70 " +
                (active
                  ? "border-brand-accent/30 bg-brand-deep/5 ring-1 ring-brand-accent/20"
                  : "border-slate-200 bg-slate-50 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700")
              }
              data-testid={`algorithm-${algorithm.name}`}
            >
              <span
                className={
                  "block text-xs font-bold " + (active ? "text-brand-deep" : "text-slate-500 dark:text-slate-400")
                }
              >
                {algorithm.label}
              </span>
              <span className="mt-0.5 block text-[10px] text-slate-500 dark:text-slate-400">
                {algorithm.explanation}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
