import { useCallback, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { useBackToClose } from "@/hooks/useBackToClose";
import { AlertTriangle, ArrowLeft, ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Saved } from "@/hooks/useScheduleEdits";

/** One setting: what it is called, what it is set to, and the screen that changes it. */
export interface Setting<K extends string> {
  id: K;
  title: string;
  /** What is chosen, in words. */
  says: string;
  /** What stands in the way of it, in a few words. */
  trouble?: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>;
  /** Not known yet: the row waits. */
  waiting?: boolean;
  screen: (at: ScreenPlace<K>) => React.ReactNode;
}

/** Where a setting's screen stands: how to leave it, and how it is asked to be left. */
export interface ScreenPlace<K extends string = never> {
  onBack: () => void;
  /** To another setting's screen, once changes made here are settled. */
  goTo: (id: K) => void;
  /** What a screen with changes not saved does when asked to go; null while there are none. */
  asked: React.MutableRefObject<((then: () => void) => void) | null>;
  onUnsaved: (unsaved: boolean) => void;
}

export interface SettingsHandle<K extends string> {
  /** Runs `then`, once the reader has said what becomes of changes they haven't saved. */
  leave: (then: () => void) => void;
  open: (id: K) => void;
  home: () => void;
}

/**
 * A short list of settings, as a phone has them: a row says what is chosen, and opens a screen
 * of its own in the list's place. Back returns to the row it came from.
 */
export function SettingsList<K extends string>({
  settings,
  above,
  below,
  handle,
  onUnsaved,
}: {
  settings: readonly Setting<K>[];
  above?: React.ReactNode;
  below?: React.ReactNode;
  handle?: React.Ref<SettingsHandle<K>>;
  /** Whether the open screen holds changes that aren't saved: what holds the list then asks before it goes. */
  onUnsaved: (unsaved: boolean) => void;
}) {
  const [open, setOpen] = useState<K | null>(null);
  const cameFrom = useRef<K | null>(null);
  const rows = useRef(new Map<K, HTMLButtonElement>());
  const asked = useRef<((then: () => void) => void) | null>(null);
  const shown = settings.find((s) => s.id === open && !s.waiting) ?? null;
  const at = shown?.id ?? null;
  useEffect(() => {
    if (at === null && cameFrom.current) rows.current.get(cameFrom.current)?.focus();
    if (at === null) cameFrom.current = null;
  }, [at]);
  const goTo = useCallback((id: K) => {
    cameFrom.current = id;
    setOpen(id);
  }, []);
  const onBack = useCallback(() => setOpen(null), []);
  useBackToClose(shown !== null, () => (asked.current ? asked.current(onBack) : onBack()));
  useImperativeHandle(
    handle,
    () => ({
      leave: (then) => (asked.current ? asked.current(then) : then()),
      open: goTo,
      home: () => {
        // Asked for from elsewhere on the page: the focus is the asker's to place.
        cameFrom.current = null;
        setOpen(null);
      },
    }),
    [goTo],
  );

  if (shown) {
    return (
      <div key={shown.id} className="contents">
        {shown.screen({
          onBack,
          goTo: (id) => (asked.current ? asked.current(() => goTo(id)) : goTo(id)),
          asked,
          onUnsaved,
        })}
      </div>
    );
  }
  return (
    <div className="space-y-5 p-4">
      {above}
      <ul
        aria-label="Settings"
        className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card"
      >
        {settings.map(({ id, title, says, trouble, icon: Icon, waiting }) => (
          <li key={id}>
            <button
              type="button"
              ref={(el) => {
                if (el) rows.current.set(id, el);
                else rows.current.delete(id);
              }}
              onClick={() => goTo(id)}
              disabled={waiting}
              className="flex w-full items-center gap-3 px-3 py-3 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted disabled:hover:bg-transparent"
              data-testid={`front-page-row-${id}`}
            >
              <span aria-hidden="true" className="shrink-0 text-muted-foreground">
                <Icon className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground">{title}</span>
                <span className="block break-words text-sm text-muted-foreground">{waiting ? "Checking…" : says}</span>
                {!waiting && trouble}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {below}
    </div>
  );
}

/** What stands in the way of a setting, on its row. */
export function RowTrouble({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return (
    <span className="mt-0.5 flex items-start gap-1 text-sm text-amber-700 dark:text-amber-400" data-testid={testId}>
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {children}
    </span>
  );
}

/**
 * The reader's draft of a screen. It follows what is saved while they haven't touched it; a
 * save that fails, or another device's edit landing, leaves what they typed where it was.
 */
export function useDraft<T>(saved: T): [T, (change: Partial<T>) => void] {
  const key = JSON.stringify(saved);
  const [draft, setDraft] = useState(saved);
  const synced = useRef(key);
  useEffect(() => {
    const was = synced.current;
    synced.current = key;
    if (was !== key) setDraft((d) => (JSON.stringify(d) === was ? (JSON.parse(key) as T) : d));
  }, [key]);
  const set = useCallback((change: Partial<T>) => setDraft((d) => ({ ...d, ...change })), []);
  return [draft, set];
}

/**
 * One setting's screen: Back and its name at the top, one Save at the bottom (each save is a
 * signature), and what the reader changed asked about before it is lost.
 */
export function SettingScreen({
  title,
  place,
  changed,
  canSave = true,
  saving,
  onSave,
  action,
  error = null,
  children,
}: {
  title: string;
  place: ScreenPlace;
  /** The draft isn't what is saved. */
  changed: boolean;
  /** The draft can be saved as it stands. */
  canSave?: boolean;
  /** A save is out, from here or from anything else that writes the schedule. */
  saving: boolean;
  onSave: () => Promise<Saved>;
  /** Beside the title: a switch that saves as it is pressed. */
  action?: React.ReactNode;
  /** Why something here that saves by itself didn't. */
  error?: string | null;
  children: React.ReactNode;
}) {
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const [failed, setFailed] = useState<Saved | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const askId = useId();
  useEffect(() => heading.current?.focus(), []);
  const { asked, onBack, onUnsaved } = place;
  useEffect(() => {
    asked.current = changed ? (then) => setLeaving(() => then) : null;
    onUnsaved(changed);
    // Put back by hand while it was being asked about: nothing is left to ask.
    if (!changed) setLeaving(null);
  }, [changed, asked, onUnsaved]);
  useEffect(
    () => () => {
      asked.current = null;
      onUnsaved(false);
    },
    [asked, onUnsaved],
  );
  const asking = !!leaving;
  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);

  const save = async (then: () => void) => {
    setFailed(null);
    const outcome = await onSave();
    if (outcome.ok) then();
    else {
      setLeaving(null);
      setFailed(outcome);
    }
  };
  // One that didn't reach the reader's other devices can be sent again as it is.
  const again = !!failed && !failed.ok && failed.error !== null;
  const ready = canSave && (changed || again) && !saving;
  const why = failed && !failed.ok && failed.error;
  return (
    <div className="flex flex-1 flex-col">
      <div className="sticky top-0 z-10 flex items-center gap-1 border-b border-border bg-card px-2 py-2">
        <Button
          size="icon"
          variant="ghost"
          className="h-10 w-10 shrink-0"
          aria-label="Back"
          onClick={() => (asked.current ? asked.current(onBack) : onBack())}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Button>
        <h2 ref={heading} tabIndex={-1} className="min-w-0 flex-1 text-base font-semibold text-foreground outline-none">
          {title}
        </h2>
        {action}
      </div>
      <div className="flex-1 space-y-5 p-4">{children}</div>
      <div className="sticky bottom-0 z-10 space-y-2 border-t border-border bg-card p-3">
        {!saving && (why || error) && (
          <p className="text-sm text-amber-700 dark:text-amber-400" role="alert">
            {why && failed && !failed.ok && failed.here ? "Saved on this device only: " : "Not saved: "}
            {why || error}
          </p>
        )}
        {leaving && !saving ? (
          <div role="alertdialog" aria-labelledby={askId} className="space-y-2">
            <p id={askId} className="text-sm font-medium text-foreground">
              Save your changes?
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  asked.current = null;
                  leaving();
                }}
              >
                Don't save
              </Button>
              <Button ref={keep} onClick={() => void save(leaving)} disabled={!canSave}>
                Save
              </Button>
            </div>
          </div>
        ) : (
          <Button className="w-full" disabled={!ready} onClick={() => void save(onBack)}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
            {saving ? "Saving…" : "Save"}
          </Button>
        )}
      </div>
    </div>
  );
}
