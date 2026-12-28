/**
 * What stands around anything being written on the Create page: the way back, whether it is kept, what
 * it is, the drafts, and Publish. One screen tall, as Messages is, and on a phone held to what shows
 * above the keyboard, so an article's formatting stands just over it.
 */
import type { ReactNode, RefObject } from "react";
import { ArrowLeft, FileText, MessageSquare, type LucideIcon } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { useEditingText } from "@/hooks/useEditingText";
import { useGoBack } from "@/hooks/useGoBack";
import { useKeyboardViewport } from "@/hooks/useKeyboardViewport";
import type { PieceKind } from "@/lib/turnInto";
import { cn } from "@/lib/utils";

/** What this is, and what else it could be. */
export interface Kinds {
  now: PieceKind;
  /** Without it, it is past being anything else: what is published already, or begun to be. */
  pick?: (kind: PieceKind) => void;
  /** How many drafts are kept. */
  drafts: number;
  /** Said where what this was turned from is still there. */
  note?: string;
}

const KINDS: { kind: PieceKind; label: string; Icon: LucideIcon }[] = [
  { kind: "post", label: "Post", Icon: MessageSquare },
  { kind: "article", label: "Article", Icon: FileText },
];

function KindPicker({ now, pick }: Kinds) {
  if (!pick) return null;
  return (
    <div
      role="group"
      aria-label="What you're making"
      className="flex shrink-0 rounded-full bg-slate-100 p-1 dark:bg-slate-800"
    >
      {KINDS.map(({ kind, label, Icon }) => (
        <button
          key={kind}
          type="button"
          aria-pressed={kind === now}
          onClick={() => kind !== now && pick(kind)}
          className={cn(
            "flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50",
            kind === now
              ? "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-slate-100"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white",
          )}
          data-testid={`create-${kind}`}
        >
          <Icon className="h-4 w-4" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}

const DraftsLink = ({ drafts }: Kinds) =>
  drafts > 0 ? (
    <Button asChild size="sm" variant="ghost" className="shrink-0">
      <Link href="/create/drafts">
        Drafts <span className="font-normal text-slate-500 dark:text-slate-400">{drafts}</span>
      </Link>
    </Button>
  ) : null;

/** On a phone, at the head of what scrolls: there to begin with, and out of the way of the words after. */
export function KindRow(kinds: Kinds) {
  return (
    <>
      {(kinds.pick || kinds.drafts > 0) && (
        <div className="flex items-center justify-between gap-2 px-3 pt-3 md:hidden">
          <KindPicker {...kinds} />
          <span className="flex-1" />
          <DraftsLink {...kinds} />
        </div>
      )}
      {kinds.note && (
        <p role="status" className="px-4 pt-4 text-center text-sm text-slate-600 dark:text-slate-300">
          {kinds.note}
        </p>
      )}
    </>
  );
}

export function WriteFrame({
  page,
  kinds,
  title,
  begun,
  held = true,
  status,
  mark,
  help,
  publish,
  onBack,
  children,
}: {
  page: RefObject<HTMLDivElement>;
  kinds: Kinds;
  /** What the page is called to whoever can't see it. */
  title: string;
  /** Something is written in it, so it is among the drafts as it is left. */
  begun: boolean;
  /** Held above the phone's keyboard; not while something is open over it. */
  held?: boolean;
  status: ReactNode;
  mark?: ReactNode;
  help?: ReactNode;
  publish: ReactNode;
  onBack?: () => void;
  children: ReactNode;
}) {
  const editing = useEditingText();
  useKeyboardViewport(editing && held, page);
  const goBack = useGoBack();
  return (
    <div
      ref={page}
      className={cn(
        "relative flex flex-col bg-background text-foreground",
        // As pages/AssistantPage has it: the phone's tab bar steps aside while a field has focus.
        editing
          ? "mb-[calc(-1*var(--bs-chrome-tabbar,0px))] h-[calc(100dvh-var(--bs-bottom-chrome,0px)+var(--bs-chrome-tabbar,0px))]"
          : "h-[calc(100dvh-var(--bs-bottom-chrome,0px))]",
      )}
      data-testid="page-create"
    >
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-2 sm:px-4">
        <h1 className="sr-only">{title}</h1>
        {/* The picker in the middle of the bar, whatever stands at either end. */}
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Back"
            title="Back"
            className="shrink-0"
            onClick={() => {
              onBack?.();
              goBack(begun || kinds.drafts ? "/create/drafts" : "/dashboard");
            }}
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </Button>
          <p role="status" className="min-w-0 truncate text-sm text-slate-500 dark:text-slate-400">
            {status}
          </p>
          {mark}
        </div>
        <div className="hidden md:block">
          <KindPicker {...kinds} />
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 md:flex-1">
          <span className="hidden md:block">
            <DraftsLink {...kinds} />
          </span>
          {help}
          {publish}
        </div>
      </header>
      {children}
    </div>
  );
}
