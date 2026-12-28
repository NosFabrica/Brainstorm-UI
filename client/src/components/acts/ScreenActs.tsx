/**
 * What was done from a screen's buttons, held above the screen: its tabs change, it is run again and its
 * card is closed, and what was signed is still there to undo (docs/adr/0017). A card open in its own place
 * claims its act; whatever nobody claims is drawn at the end.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { ActCard } from "@/components/acts/ActCard";
import type { HeldAct } from "@/lib/assistant/actions/act";

/** The acts of one screen, and how one is pressed: the conversation's in the chat, the page's own at /screens. */
export interface ScreenActs {
  /** Those something came of. */
  acts: readonly HeldAct[];
  /** What is being signed, by its id: one at a time. */
  signing: string | null;
  press: (act: HeldAct, keys: string[], reason?: string) => void;
  undo: (act: HeldAct) => void;
}

const Held = createContext<(ScreenActs & { screen: string; claim: (id: string) => () => void }) | null>(null);

/** The acts of the screen this is drawn in; null where it offers none. */
export const useActsHere = () => useContext(Held);

/** This act has its card open here, for as long as it does. */
export function useClaim(id: string | undefined) {
  const claim = useActsHere()?.claim;
  useEffect(() => (id && claim ? claim(id) : undefined), [id, claim]);
}

export function ScreenActsHeld({
  screen,
  acts,
  settled = true,
  onOpen,
  children,
}: {
  screen: string;
  acts?: ScreenActs;
  /** Whether what was done is drawn here: once, where a conversation shows the same screen twice. */
  settled?: boolean;
  onOpen?: (e: MouseEvent) => void;
  children: ReactNode;
}) {
  const [claimed, setClaimed] = useState<readonly string[]>([]);
  const claim = useCallback((id: string) => {
    setClaimed((was) => [...was, id]);
    return () => setClaimed((was) => was.filter((one) => one !== id));
  }, []);
  const here = useMemo(() => (acts ? { ...acts, screen, claim } : null), [acts, screen, claim]);
  const rest = settled
    ? (acts?.acts ?? []).filter((a) => (a.done.length || a.left.length) && !claimed.includes(a.id))
    : [];
  return (
    <Held.Provider value={here}>
      {children}
      {acts && rest.length > 0 && (
        <section className="space-y-2" aria-label="Done from this screen" data-testid="screen-acts" data-noopen="">
          <h4 className="text-xs font-medium text-slate-500 dark:text-slate-400">Done from this screen</h4>
          {rest.map((act) => (
            <ActCard
              key={act.id}
              act={act}
              working={acts.signing === act.id}
              held={acts.signing !== null}
              onConfirm={(keys, reason) => acts.press(act, keys, reason)}
              onDecline={() => {}}
              onUndo={() => acts.undo(act)}
              onOpen={onOpen}
            />
          ))}
        </section>
      )}
    </Held.Provider>
  );
}
