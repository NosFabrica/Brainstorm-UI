/**
 * The person's account as the chat found it (lib/assistant/health): what is wrong first, with where to
 * put it right, and what is fine folded away. "Test sending" is here and nowhere else: it writes to
 * their relays and servers, so only their press does it, and the card says what goes.
 */
import { useState, type MouseEvent } from "react";
import { Link } from "wouter";
import { CheckCircle2, CircleAlert, CircleHelp, Lightbulb, Loader2, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { VERDICT_SAID, verdictOf, type HealthCheck, type HealthLevel, type HealthVerdict } from "@/lib/accountHealth";
import { pageFor } from "@/lib/assistant/pages/catalog";
import { settingOf } from "@/lib/assistant/settings/catalog";
import { tone, type Tone } from "@/lib/tones";
import { cn } from "@/lib/utils";
import { testSending } from "@/services/assistant/health";
import type { HealthEntry } from "./entries";

const LOOK: Record<HealthLevel, { icon: LucideIcon; tone: Tone; said: string }> = {
  fix: { icon: CircleAlert, tone: "warning", said: "To fix" },
  unknown: { icon: CircleHelp, tone: "neutral", said: "Not known" },
  optional: { icon: Lightbulb, tone: "info", said: "Optional" },
  ok: { icon: CheckCircle2, tone: "success", said: "Fine" },
};
const VERDICT_LEVEL: Record<HealthVerdict, HealthLevel> = {
  urgent: "fix",
  "needs-fixing": "fix",
  "nothing-wrong-found": "unknown",
  healthy: "ok",
};
const ON_LIST = { relays: "Relay", "dm-inbox-relays": "Message relay", "file-servers": "File server" } as const;

/** Where it is put right: its own page, or the list's that names it. Nothing for what is fine or can't be told. */
function fixOf(check: HealthCheck): { path: string; name: string } | null {
  if (check.level === "ok" || check.level === "unknown") return null;
  const key = check.page ?? (check.on && settingOf(check.on.list)?.page);
  const page = key ? pageFor(key) : null;
  return page && "path" in page ? page : null;
}

function Row({ check, onOpen }: { check: HealthCheck; onOpen: (e: MouseEvent) => void }) {
  const look = check.urgent ? { ...LOOK.fix, tone: "danger" as const } : LOOK[check.level];
  const fix = fixOf(check);
  return (
    <li className="flex items-start gap-2.5 py-2.5" data-testid="assistant-health-check" data-level={check.level}>
      <look.icon className={cn("mt-0.5 h-4 w-4 shrink-0", tone(look.tone).icon)} aria-label={look.said} />
      <div className="min-w-0 flex-1 text-sm">
        <p className="break-words font-medium text-slate-800 dark:text-slate-100">
          {check.title}
          {check.on && (
            <span className="ml-1.5 text-xs font-normal text-slate-500 dark:text-slate-400">
              {ON_LIST[check.on.list]}
            </span>
          )}
        </p>
        <p className="break-words text-slate-500 dark:text-slate-400">
          {check.detail}
          {check.removable && " If it stays that way, remove it. The rest of your list works fine without it."}
        </p>
        {fix && (
          <Link
            href={fix.path}
            onClick={onOpen}
            className="mt-1 inline-block text-xs font-medium text-brand-link hover:underline"
          >
            Open {fix.name}
          </Link>
        )}
        {/* The relay list has no page of its own: the chat changes it. */}
        {check.level === "fix" && check.on?.list === "relays" && !fix && (
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Ask here to {check.removable ? "remove" : "replace or remove"} it.
          </p>
        )}
      </div>
    </li>
  );
}

export function HealthCard({
  me,
  entry,
  onEntry,
  onOpen,
}: {
  me: string;
  entry: HealthEntry;
  /** Tested from its card: how it stands now. */
  onEntry: (entry: HealthEntry) => void;
  onOpen: (e: MouseEvent) => void;
}) {
  const [testing, setTesting] = useState(false);
  const [failed, setFailed] = useState(false);
  const { checks, at, testedAt } = entry.read;
  const verdict = verdictOf(checks);
  const { icon: Icon, tone: toned } = LOOK[VERDICT_LEVEL[verdict]];
  const rest = checks.filter((c) => c.level !== "ok");
  const fine = checks.filter((c) => c.level === "ok");
  // Said of every list the test sends to, not only of those still to be tested.
  const lists = new Set(checks.flatMap((c) => (c.on ? [c.on.list] : [])));
  const testable = lists.size > 0 && (!!testedAt || checks.some((c) => c.untested));

  const test = async () => {
    setTesting(true);
    setFailed(false);
    try {
      onEntry({ ...entry, read: await testSending(me, [...lists]) });
    } catch {
      setFailed(true);
    } finally {
      setTesting(false);
    }
  };

  return (
    <Card className="space-y-2 p-3" data-testid="assistant-health" data-verdict={verdict}>
      <h3 className="flex items-start gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
        <Icon
          className={cn("mt-0.5 h-5 w-5 shrink-0", tone(verdict === "urgent" ? "danger" : toned).icon)}
          aria-hidden
        />
        {VERDICT_SAID[verdict]}
      </h3>
      {rest.length > 0 && (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {rest.map((check) => (
            <Row key={check.id} check={check} onOpen={onOpen} />
          ))}
        </ul>
      )}
      {fine.length > 0 && (
        <details data-testid="assistant-health-fine">
          <summary className="cursor-pointer select-none text-sm text-slate-500 dark:text-slate-400">
            {fine.length} {fine.length === 1 ? "check is" : "checks are"} fine
          </summary>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {fine.map((check) => (
              <Row key={check.id} check={check} onOpen={onOpen} />
            ))}
          </ul>
        </details>
      )}
      {(testable || testing) && (
        <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            To check whether they accept what you send, we have to send something.
            {lists.has("relays") &&
              " Your relays get your latest profile, lists or post if they don't have it, plus a public reply to you."}
            {lists.has("dm-inbox-relays") && " Your message relays get a hidden test message that expires in an hour."}
            {lists.has("file-servers") && " Your file servers get two tiny files, deleted right after."} Your signer may
            ask you to approve this, and signing in tells a relay who you are.
          </p>
          <Button size="sm" onClick={() => void test()} disabled={testing} data-testid="assistant-health-test">
            {testing ? (
              <>
                <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> Testing…
              </>
            ) : (
              <>{testedAt ? "Test again" : "Test sending"}</>
            )}
          </Button>
        </div>
      )}
      {failed && (
        <p className="text-xs text-red-600 dark:text-red-400" role="alert">
          The test couldn&apos;t be run. Try again.
        </p>
      )}
      <p className="text-[11px] text-slate-400 dark:text-slate-500">
        Checked {new Date(at).toLocaleString()}
        {testedAt ? ", with sending tested" : ""}
      </p>
    </Card>
  );
}
