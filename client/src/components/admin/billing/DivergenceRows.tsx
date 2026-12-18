/**
 * The divergence report's rows as an admin reads them: a person (kind-0 name
 * and picture, npub beneath), what they pay for versus what they're on, a
 * status chip, a date, an error — and, where the server has one, the action.
 * Rows read every field tolerantly: a lagging server may omit some.
 */
import { Ban, Loader2, Plus, RefreshCw, RotateCcw, User, ExternalLink } from "lucide-react";
import { eventLabel, eventTone, failureLabel, sourceLabel, statusLabel } from "./billingEventCopy";
import { FlashFactsStrip } from "./FlashFactsStrip";
import type { SignupGroup } from "./divergenceSections";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Chip } from "@/components/ui/chip";
import type { Tone } from "@/lib/tones";
import { formatBillingDate } from "@/lib/plans";
import { npubFromPubkey } from "@/lib/shareId";
import type {
  AbandonedCheckoutRow,
  ExhaustedEventRow,
  FailingSyncRow,
  PolicyMismatchRow,
  RetiredPlanSubscriberRow,
  StaleSyncRow,
  UnmappedPlanRow,
  UnrecognisedStatusRow,
  UnresolvedSignupRow,
} from "@/services/api";

export type ProfileBits = { name?: string; picture?: string };

export function statusTone(status: string): Tone {
  if (status === "active" || status === "trial") return "success";
  if (status === "pending" || status === "past_due" || status === "paused") return "warning";
  return "neutral";
}

function shortNpub(pubkey: string): { short: string; full: string } {
  try {
    const full = npubFromPubkey(pubkey);
    return { short: `${full.slice(0, 12)}…${full.slice(-5)}`, full };
  } catch {
    return { short: `${pubkey.slice(0, 8)}…`, full: pubkey };
  }
}

/** The same identity cell the roster uses: picture, name, npub beneath. */
export function PersonCell({ pubkey, profile }: { pubkey: string; profile?: ProfileBits }) {
  const who = shortNpub(pubkey);
  return (
    <span
      className="flex min-w-0 items-center gap-2"
      title={profile?.name ? `${profile.name} — ${who.full}` : who.full}
    >
      <Avatar className="h-6 w-6 shrink-0">
        {profile?.picture ? (
          <AvatarImage src={profile.picture} alt={profile?.name || "Subscriber"} className="object-cover" />
        ) : null}
        <AvatarFallback className="border border-slate-200 bg-slate-100 text-[10px] text-slate-400 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-500">
          {profile?.name?.charAt(0)?.toUpperCase() || <User className="h-3 w-3 text-slate-300 dark:text-slate-600" />}
        </AvatarFallback>
      </Avatar>
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="max-w-[180px] truncate text-sm font-medium text-slate-800 dark:text-slate-100">
          {profile?.name || who.short}
        </span>
        {profile?.name && (
          <span className="max-w-[180px] truncate font-mono text-[10px] text-slate-400 dark:text-slate-500">
            {who.short}
          </span>
        )}
      </span>
    </span>
  );
}

const rowActionClass =
  "inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:border-brand-accent/40 hover:text-brand-deep disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-white";

export function ResyncButton({
  kind,
  pubkey,
  busy,
  onResync,
  className = "",
}: {
  kind: string;
  pubkey: string;
  busy: boolean;
  onResync: (pubkey: string) => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => onResync(pubkey)}
      title="Re-read this subscriber from Flash now and reapply what it grants"
      className={`${rowActionClass} ${className}`}
      data-testid={`billing-divergence-resync-${kind}-${pubkey.slice(0, 8)}`}
    >
      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Resync
    </button>
  );
}

/** Lets go of an admin's override so billing decides the tier again — never a
 *  PUT of the default policy, which would itself be an override. */
function ResetOverrideButton({
  pubkey,
  busy,
  onReset,
}: {
  pubkey: string;
  busy: boolean;
  onReset: (pubkey: string) => void;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => onReset(pubkey)}
      title="Drop the admin override so billing decides this tier again"
      className={rowActionClass}
      data-testid={`billing-divergence-reset-${pubkey.slice(0, 8)}`}
    >
      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />} Reset to default
    </button>
  );
}

const rowClass =
  "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg bg-white/60 px-2.5 py-2 dark:bg-slate-900/40";
const meta = "text-xs text-slate-500 dark:text-slate-400";

export function PolicyMismatchRowView({
  kind,
  row,
  profile,
  policyName,
  busy,
  onResync,
  onReset,
}: {
  kind: "policy_mismatch" | "admin_overrides";
  row: PolicyMismatchRow;
  profile?: ProfileBits;
  policyName: (id: number | null | undefined) => string;
  busy: boolean;
  onResync?: (pubkey: string) => void;
  /** Only where an admin holds the tier — there is nothing to let go of otherwise. */
  onReset?: (pubkey: string) => void;
}) {
  const pk8 = row.pubkey?.slice(0, 8) ?? "";
  return (
    <li className={rowClass} data-testid={`billing-${kind === "policy_mismatch" ? "mismatch" : "override"}-${pk8}`}>
      <PersonCell pubkey={row.pubkey ?? ""} profile={profile} />
      <span className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 ${meta}`}>
        {row.flash_status && (
          <Chip tone={statusTone(row.flash_status)} size="sm">
            {statusLabel(row.flash_status)}
          </Chip>
        )}
        <span>
          Pays for{" "}
          <span className="font-medium text-slate-700 dark:text-slate-200">
            {policyName(row.granted_scheduling_id)}
          </span>
          {" · on "}
          <span className="font-medium text-slate-700 dark:text-slate-200">{policyName(row.scheduling_id)}</span>
        </span>
        {row.scheduling_source && (
          <span className="text-slate-400 dark:text-slate-500">{sourceLabel(row.scheduling_source)}</span>
        )}
      </span>
      {onResync && row.pubkey && <ResyncButton kind={kind} pubkey={row.pubkey} busy={busy} onResync={onResync} />}
      {onReset && row.pubkey && <ResetOverrideButton pubkey={row.pubkey} busy={busy} onReset={onReset} />}
    </li>
  );
}

export function StaleSyncRowView({
  row,
  profile,
  busy,
  onResync,
}: {
  row: StaleSyncRow;
  profile?: ProfileBits;
  busy: boolean;
  onResync: (pubkey: string) => void;
}) {
  const pk8 = row.pubkey?.slice(0, 8) ?? "";
  return (
    // Three parts: the person, the facts, Resync. On a desk they share one
    // line; on a phone Resync stays beside the person and the facts take a
    // full line beneath, inset to the name.
    <li className={rowClass} data-testid={`billing-stale-${pk8}`}>
      <span className="order-1 min-w-0">
        <PersonCell pubkey={row.pubkey ?? ""} profile={profile} />
      </span>
      <span
        className={`order-3 flex basis-full flex-wrap items-center gap-2 pl-[34px] sm:order-2 sm:flex-1 sm:basis-auto sm:pl-0 ${meta}`}
        data-testid={`billing-stale-meta-${pk8}`}
      >
        {row.flash_status && (
          <Chip tone={statusTone(row.flash_status)} size="sm">
            {statusLabel(row.flash_status)}
          </Chip>
        )}
        <span>Last read {row.last_synced_at ? formatBillingDate(row.last_synced_at) : "never"}</span>
      </span>
      {row.pubkey && (
        <ResyncButton
          kind="stale_syncs"
          pubkey={row.pubkey}
          busy={busy}
          onResync={onResync}
          className="order-2 sm:order-3"
        />
      )}
    </li>
  );
}

export function FailingSyncRowView({
  row,
  profile,
  busy,
  onResync,
}: {
  row: FailingSyncRow;
  profile?: ProfileBits;
  busy: boolean;
  onResync: (pubkey: string) => void;
}) {
  const pk8 = row.pubkey?.slice(0, 8) ?? "";
  return (
    // Same three parts as a stale row: at 390px the message used to wrap one
    // word, then one letter, per line in the sliver left beside Resync.
    <li className={rowClass} data-testid={`billing-failing-${pk8}`}>
      <span className="order-1 min-w-0">
        <PersonCell pubkey={row.pubkey ?? ""} profile={profile} />
      </span>
      <span
        className={`order-3 min-w-0 basis-full pl-[34px] sm:order-2 sm:flex-1 sm:basis-auto sm:pl-0 ${meta}`}
        data-testid={`billing-failing-meta-${pk8}`}
      >
        <span
          className="break-words text-[12px] text-red-600 dark:text-red-400"
          title={row.last_sync_error ?? undefined}
        >
          {failureLabel(row.last_sync_error) ?? "read failed"}
        </span>
        {row.last_synced_at && (
          <span className="ml-2 text-slate-400 dark:text-slate-500">
            last good read {formatBillingDate(row.last_synced_at)}
          </span>
        )}
      </span>
      {row.pubkey && (
        <ResyncButton
          kind="failing_syncs"
          pubkey={row.pubkey}
          busy={busy}
          onResync={onResync}
          className="order-2 sm:order-3"
        />
      )}
    </li>
  );
}

export function UnrecognisedStatusRowView({ row }: { row: UnrecognisedStatusRow }) {
  return (
    <li className={rowClass} data-testid={`billing-unrecognised-${row.flash_status}`}>
      <span className="flex items-center gap-2">
        <Chip tone="warning" size="sm">
          {row.flash_status ?? "?"}
        </Chip>
        <span className="text-sm text-slate-700 dark:text-slate-200">
          {row.subscribers ?? 0} {row.subscribers === 1 ? "subscriber" : "subscribers"} held on their current tier
        </span>
      </span>
    </li>
  );
}

export function AbandonedCheckoutRowView({
  row,
  profile,
  flashUrl,
}: {
  row: AbandonedCheckoutRow;
  profile?: ProfileBits;
  flashUrl: (id: string) => string;
}) {
  const pk8 = row.pubkey?.slice(0, 8) ?? "";
  return (
    <li className={rowClass} data-testid={`billing-abandoned-${pk8}`}>
      <PersonCell pubkey={row.pubkey ?? ""} profile={profile} />
      <span className={`flex items-center gap-2 ${meta}`}>
        <span>Started {row.sync_error_since ? formatBillingDate(row.sync_error_since) : "—"}, never paid</span>
        {row.flash_subscription_id && (
          <a
            href={flashUrl(row.flash_subscription_id)}
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-1 text-brand-link hover:underline"
          >
            Flash <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </span>
    </li>
  );
}

export function RetiredPlanRowView({
  row,
  profile,
  flashUrl,
  policyName,
}: {
  row: RetiredPlanSubscriberRow;
  profile?: ProfileBits;
  flashUrl: (id: string) => string;
  policyName: (id: number | null | undefined) => string;
}) {
  const pk8 = row.pubkey?.slice(0, 8) ?? "";
  return (
    <li className={rowClass} data-testid={`billing-retired-${pk8}`}>
      <PersonCell pubkey={row.pubkey ?? ""} profile={profile} />
      {/* The heading already says they renew on a retired plan; the row says
          what that grants, and links out the way the abandoned row does. */}
      <span className={`flex flex-wrap items-center gap-2 ${meta}`}>
        {row.flash_status && (
          <Chip tone={statusTone(row.flash_status)} size="sm">
            {statusLabel(row.flash_status)}
          </Chip>
        )}
        <span>
          {row.granted_scheduling_id != null ? `Grants ${policyName(row.granted_scheduling_id)}` : "Grants nothing yet"}
        </span>
        {row.flash_subscription_id && (
          <a
            href={flashUrl(row.flash_subscription_id)}
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-1 text-brand-link hover:underline"
            data-testid={`billing-retired-flash-${pk8}`}
          >
            Flash <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </span>
    </li>
  );
}

/** An event replay gave up on: what happened, how many tries, why it's stuck —
 *  and whether it's the same signup already listed above. */
export function ExhaustedEventRowView({
  row,
  listedAbove = false,
  children,
}: {
  row: ExhaustedEventRow;
  listedAbove?: boolean;
  children?: React.ReactNode;
}) {
  const why = failureLabel(row.process_error);
  return (
    <li className={rowClass} data-testid={`billing-exhausted-${row.id}`}>
      <EventLead
        event={row.event}
        title={eventLabel(row.event)}
        sub={`gave up after ${row.attempts ?? "?"} tries${why ? ` · ${why}` : ""}`}
      />
      <span className="flex items-center gap-2">
        {listedAbove && <span className="text-[11px] text-slate-400 dark:text-slate-500">listed above</span>}
        {children}
      </span>
    </li>
  );
}

/** A paying signup on a plan with no mapping: the ids to map, and the button that maps them. */
export function UnmappedPlanRowView({
  row,
  others = [],
  profile,
  flashUrl,
  busy = false,
  onCreateMapping,
  onDismiss,
}: {
  row: UnmappedPlanRow;
  /** The same subscription's other deliveries; a dismiss settles them with this one. */
  others?: UnmappedPlanRow[];
  profile?: ProfileBits;
  flashUrl: (id: string) => string;
  busy?: boolean;
  onCreateMapping: (row: UnmappedPlanRow) => void;
  onDismiss?: (subscriptionId: string) => void;
}) {
  const subscriptionId = row.flash_subscription_id;
  return (
    <li className={rowClass} data-testid={`billing-unmapped-${row.id}`}>
      <span className="flex min-w-0 flex-col gap-1">
        {row.external_ref && row.external_ref.length === 64 ? (
          <PersonCell pubkey={row.external_ref} profile={profile} />
        ) : (
          <span className="text-sm text-slate-700 dark:text-slate-200">
            {row.event ?? "event"} #{row.id}
          </span>
        )}
        <span className={`flex flex-wrap items-center gap-x-2 ${meta}`}>
          <span>
            service{" "}
            <span className="font-mono text-[11px] text-slate-700 dark:text-slate-200">
              {row.flash_service_id ?? "?"}
            </span>
            {" · plan "}
            <span className="font-mono text-[11px] text-slate-700 dark:text-slate-200">{row.flash_plan_id ?? "?"}</span>
          </span>
          {row.created_at && <span>{formatBillingDate(row.created_at)}</span>}
          {row.flash_subscription_id && (
            <a
              href={flashUrl(row.flash_subscription_id)}
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-1 text-brand-link hover:underline"
            >
              Flash <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </span>
        {others.length > 0 && (
          <ul className={`space-y-0.5 ${meta}`}>
            {others.map((o) => (
              <li key={o.id} data-testid={`billing-unmapped-delivery-${o.id}`}>
                {o.event ?? "event"} #{o.id}
                {o.created_at ? ` · ${formatBillingDate(o.created_at)}` : ""}
              </li>
            ))}
          </ul>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {onDismiss && subscriptionId && (
          <button
            type="button"
            onClick={() => onDismiss(subscriptionId)}
            disabled={busy}
            title="Write these deliveries off without granting or mapping anything — for a plan this deployment will never map"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            data-testid={`billing-unmapped-dismiss-${row.id}`}
          >
            <Ban className="h-3 w-3" /> Dismiss
          </button>
        )}
        <button
          type="button"
          onClick={() => onCreateMapping(row)}
          disabled={!row.flash_service_id || !row.flash_plan_id}
          title="Map this Flash plan to a scheduling policy; the event replays on the next sweep"
          className="inline-flex items-center gap-1 rounded-lg bg-brand-primary px-2.5 py-1 text-[11px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          data-testid={`billing-unmapped-create-${row.id}`}
        >
          <Plus className="h-3 w-3" /> Create mapping
        </button>
      </span>
    </li>
  );
}

/** A payment that named nobody: what happened and when, why it's stuck, and
 *  Flash's id — kept short and linked, the only handle it has. */
export function UnresolvedSignupRowView({
  row,
  flashUrl,
  readFlashRecord,
  children,
}: {
  row: UnresolvedSignupRow;
  flashUrl: (id: string) => string;
  /** Given, each row shows Flash's facts inline: plan, price, since, cycles, how it ends. */
  readFlashRecord?: (id: string) => Promise<unknown>;
  children?: React.ReactNode;
}) {
  const why = failureLabel(row.process_error);
  const id = row.flash_subscription_id;
  return (
    // Three parts: the lead, Flash's facts, the menu. On a desk the facts sit
    // right-aligned beside the menu; on a phone the menu stays on the lead's
    // line and the facts take the full width beneath, left-aligned.
    <li className={rowClass} data-testid={`billing-unresolved-${id ?? row.id}`}>
      <span className="order-1 min-w-0 flex-1 basis-0">
        <EventLead
          event={row.event}
          title={eventLabel(row.event)}
          date={row.created_at}
          sub={
            <>
              {why}
              {row.flash_subscription_id && (
                <>
                  {why ? " · " : ""}
                  <a
                    href={flashUrl(row.flash_subscription_id)}
                    target="_blank"
                    rel="noopener"
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-brand-link hover:underline"
                    title={row.flash_subscription_id}
                  >
                    {row.flash_subscription_id.slice(0, 8)}… <ExternalLink className="h-3 w-3" />
                  </a>
                </>
              )}
            </>
          }
        />
      </span>
      {id && readFlashRecord && (
        // Inset to the lead's text column on a phone (past the tone dot).
        <span className="order-3 basis-full pl-[18px] sm:order-2 sm:ml-auto sm:basis-auto sm:pl-0">
          <FlashFactsStrip id={id} read={readFlashRecord} testId={`billing-unresolved-flash-${id}`} />
        </span>
      )}
      <span className="order-2 sm:order-3">{children}</span>
    </li>
  );
}

/**
 * One signup that named nobody — one Flash subscription — as one entry (Enes:
 * "One signup reads as one problem"): the Flash id and Flash's facts once in
 * the header, the menu on the thing it acts on, and every delivery the report
 * lists beneath, each with when it happened, why it's stuck and how many
 * tries the replay gave up after. What a dismiss will clear is what is shown.
 */
export function SignupGroupView({
  group,
  flashUrl,
  readFlashRecord,
  children,
}: {
  group: SignupGroup;
  flashUrl: (id: string) => string;
  readFlashRecord?: (id: string) => Promise<unknown>;
  children?: React.ReactNode;
}) {
  const sid = group.subscriptionId;
  const key = sid ?? `delivery-${group.deliveries[0]?.id ?? "x"}`;
  return (
    <li className="rounded-lg bg-white/60 px-2.5 py-2 dark:bg-slate-900/40" data-testid={`billing-unresolved-${key}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="order-1 flex min-w-0 items-center gap-2">
          {sid ? (
            <a
              href={flashUrl(sid)}
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-1 font-mono text-[12px] text-brand-link hover:underline"
              title={sid}
              data-testid={`billing-unresolved-flash-link-${sid}`}
            >
              {sid.slice(0, 8)}… <ExternalLink className="h-3 w-3" />
            </a>
          ) : (
            <span className={meta}>No Flash id on this delivery — nothing here can settle it</span>
          )}
        </span>
        {sid && readFlashRecord && (
          <span className="order-3 basis-full sm:order-2 sm:ml-auto sm:basis-auto">
            <FlashFactsStrip id={sid} read={readFlashRecord} testId={`billing-unresolved-flash-${sid}`} />
          </span>
        )}
        <span className="order-2 sm:order-3">{children}</span>
      </div>
      <ul className="mt-1.5 space-y-1 border-l border-slate-200 pl-3 dark:border-slate-700">
        {group.deliveries.map((d) => {
          const why = failureLabel(d.process_error);
          const tries = d.attempts != null ? `gave up after ${d.attempts} ${d.attempts === 1 ? "try" : "tries"}` : null;
          return (
            <li key={d.id} data-testid={`billing-unresolved-delivery-${d.id}`}>
              <EventLead
                event={d.event}
                title={eventLabel(d.event)}
                date={d.created_at}
                sub={[why, tries].filter(Boolean).join(" · ") || undefined}
              />
            </li>
          );
        })}
      </ul>
    </li>
  );
}

/** The two-line lead of an event row: a tone dot, what happened (and when),
 *  then why it's stuck in smaller type. */
function EventLead({
  event,
  title,
  date,
  sub,
}: {
  event: string | null | undefined;
  title: string;
  date?: string | null;
  sub?: React.ReactNode;
}) {
  const tone = eventTone(event);
  const dot = tone === "success" ? "bg-emerald-500" : tone === "warning" ? "bg-amber-500" : "bg-slate-400";
  return (
    <span className="flex min-w-0 items-start gap-2.5">
      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
          {title}
          {date && <span className="font-normal text-slate-400 dark:text-slate-500"> · {formatBillingDate(date)}</span>}
        </span>
        {sub && <span className={`mt-0.5 ${meta}`}>{sub}</span>}
      </span>
    </span>
  );
}
