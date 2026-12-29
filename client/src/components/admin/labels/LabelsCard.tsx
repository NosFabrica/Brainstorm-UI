import { useState, type ReactNode } from "react";
import { nip19 } from "nostr-tools";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { eventPath } from "@/lib/shareId";
import {
  apiClient,
  type AccountLabelRow,
  type Label,
  type LabelCampaign,
  type LabelDecision,
  type LabelPage,
  type LabelState,
} from "@/services/api";

const LABELS_KEY = "/api/admin/labels";

const LABEL_CHIP: Record<Label, { tone: "danger" | "warning" | "slate"; text: string }> = {
  scam: { tone: "danger", text: "Scam" },
  impersonation: { tone: "danger", text: "Impostor" },
  spam: { tone: "warning", text: "Spam" },
  bot: { tone: "slate", text: "Bot" },
  private: { tone: "warning", text: "Needs a person" },
};

type View = "campaigns" | "accounts" | "appeals";

const npubOf = (hex: string) => nip19.npubEncode(hex);
const short = (hex: string) => `${npubOf(hex).slice(0, 12)}…${npubOf(hex).slice(-6)}`;
const words = (err: unknown) => (err instanceof Error ? err.message : "Unknown error");
const LINK = "font-medium text-brand-deep underline underline-offset-2 dark:text-brand-accent";

function Outside({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
      {children}
    </a>
  );
}

function Posts({ pubkey, ids }: { pubkey: string; ids: string[] }) {
  return ids.slice(0, 5).map((id, i) => (
    <Outside key={id} href={eventPath({ id, pubkey })}>
      post {i + 1}
    </Outside>
  ));
}

function History({ pubkey }: { pubkey: string }) {
  const query = useQuery({
    queryKey: [LABELS_KEY, "history", pubkey],
    queryFn: () => apiClient.accountLabelHistory(pubkey),
  });
  if (query.isLoading) return <p className="text-xs text-slate-500">Loading…</p>;
  if (query.isError) return <p className="text-xs text-red-600 dark:text-red-400">{words(query.error)}</p>;
  return (
    <ul className="space-y-1 text-xs text-slate-500 dark:text-slate-400" data-testid="label-history">
      {(query.data ?? []).map((h, i) => (
        <li key={i}>
          {h.at.slice(0, 16).replace("T", " ")} UTC: {LABEL_CHIP[h.label]?.text ?? h.label} {h.state} by{" "}
          {/^[0-9a-f]{64}$/.test(h.by) ? short(h.by) : h.by}
          {h.note && ` (${h.note})`}
        </li>
      ))}
    </ul>
  );
}

function Decide({
  state,
  busy,
  onDecide,
  yes = "Confirm",
  no = "Reject",
}: {
  state: LabelState;
  busy: boolean;
  onDecide: (state: LabelDecision) => void;
  yes?: string;
  no?: string;
}) {
  return (
    <span className="ml-auto flex shrink-0 gap-2">
      {state !== "confirmed" && (
        <Button size="sm" disabled={busy} onClick={() => onDecide("confirmed")} data-testid="button-label-confirm">
          {yes}
        </Button>
      )}
      {state !== "rejected" && (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => onDecide("rejected")}
          data-testid="button-label-reject"
        >
          {state === "confirmed" ? "Take back" : no}
        </Button>
      )}
    </span>
  );
}

function CampaignRow({
  row,
  busy,
  onDecide,
}: {
  row: LabelCampaign;
  busy: boolean;
  onDecide: (d: LabelDecision) => void;
}) {
  const chip = LABEL_CHIP[row.label];
  return (
    <li className="space-y-2 rounded-xl border border-border px-4 py-3" data-testid={`campaign-row-${row.id}`}>
      <div className="flex flex-wrap items-center gap-3">
        <Chip tone={chip.tone}>{chip.text}</Chip>
        <span className="font-semibold">{row.accounts.toLocaleString()} accounts</span>
        <span className="break-all text-sm text-slate-500 dark:text-slate-400">
          {row.id.startsWith("d:") ? `share links to ${row.id.slice(2)}` : "share nearly the same text"}
        </span>
        <Decide state={row.state} busy={busy} onDecide={onDecide} />
      </div>
      <p className="text-sm">{row.evidence}</p>
      <ul className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
        {row.examples.map((x) => (
          <li key={x.pubkey} className="flex flex-wrap gap-x-3">
            <Outside href={`/p/${npubOf(x.pubkey)}`}>{short(x.pubkey)}</Outside>
            <Posts pubkey={x.pubkey} ids={x.event_ids} />
          </li>
        ))}
      </ul>
    </li>
  );
}

function AccountRow({
  row,
  busy,
  onDecide,
}: {
  row: AccountLabelRow;
  busy: boolean;
  onDecide: (d: LabelDecision) => void;
}) {
  const [history, setHistory] = useState(false);
  const chip = LABEL_CHIP[row.label];
  // By key only: this page never leads to what such an account published.
  const isPrivate = row.label === "private";
  return (
    <li className="space-y-2 rounded-xl border border-border px-4 py-3" data-testid={`label-row-${row.pubkey}`}>
      <div className="flex flex-wrap items-center gap-3">
        <Chip tone={chip.tone}>{chip.text}</Chip>
        {isPrivate ? (
          <span className="break-all font-mono text-sm">{npubOf(row.pubkey)}</span>
        ) : (
          <Outside href={`/p/${npubOf(row.pubkey)}`}>{short(row.pubkey)}</Outside>
        )}
        {!isPrivate && (
          <span className="text-sm text-slate-500 dark:text-slate-400">
            {row.scored ? "has a score" : "no score"} · found by {row.source} · {Math.round(row.confidence * 100)}% sure
          </span>
        )}
        <Decide
          state={row.state}
          busy={busy}
          onDecide={onDecide}
          {...(isPrivate ? { yes: "Handled", no: "Nothing wrong" } : {})}
        />
      </div>
      {isPrivate ? (
        <p className="text-sm">
          A person has to look at this account, outside this page. If it must go, block it under Compromised.
        </p>
      ) : (
        <p className="text-sm">{row.evidence}</p>
      )}
      {row.appealed_at && (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm" data-testid="label-appeal">
          <strong>Its owner says:</strong> {row.appeal}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        {row.copies && (
          <span>
            copies <Outside href={`/p/${npubOf(row.copies)}`}>{short(row.copies)}</Outside>
          </span>
        )}
        <Posts pubkey={row.pubkey} ids={row.event_ids} />
        <button
          type="button"
          className="text-xs text-slate-500 underline underline-offset-2 dark:text-slate-400"
          aria-expanded={history}
          onClick={() => setHistory(!history)}
          data-testid="button-label-history"
        >
          {history ? "Hide history" : "History"}
        </button>
      </div>
      {history && <History pubkey={row.pubkey} />}
    </li>
  );
}

const TAB = "rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors";
const SELECT = "h-9 rounded-md border border-input bg-background px-2 text-sm";

/** What the labelling service found, for an admin to confirm or reject. */
export function LabelsCard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [view, setView] = useState<View>("campaigns");
  const [state, setState] = useState<LabelState>("proposed");
  const [label, setLabel] = useState<Label | "">("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<{ row: LabelCampaign; state: LabelDecision } | null>(null);

  const summary = useQuery({ queryKey: [LABELS_KEY, "summary"], queryFn: () => apiClient.labelSummary() });
  const campaigns = useQuery({
    queryKey: [LABELS_KEY, "campaigns", state, page],
    queryFn: () => apiClient.listLabelCampaigns(state, page),
    enabled: view === "campaigns",
  });
  const appealed = view === "appeals";
  const accounts = useQuery({
    queryKey: [LABELS_KEY, "accounts", appealed, state, label, page],
    queryFn: () =>
      apiClient.listAccountLabels(appealed ? { appealed, page } : { state, label: label || undefined, page }),
    enabled: view !== "campaigns",
  });
  const query = view === "campaigns" ? campaigns : accounts;
  const data: LabelPage<unknown> | undefined = query.data;
  const s = summary.data;
  const waiting = Object.values(s?.accounts.proposed ?? {}).reduce((a, b) => a + b, 0);

  function open(next: Partial<{ view: View; state: LabelState; label: Label | "" }>) {
    if (next.view) setView(next.view);
    if (next.state) setState(next.state);
    if (next.label !== undefined) setLabel(next.label);
    setPage(1);
  }

  async function decide(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await action();
      toast({ title: done });
    } catch (err) {
      toast({ title: "Couldn't save the decision", description: words(err), variant: "destructive" });
    } finally {
      setBusy(false);
      // Also after a failure: one that timed out may have landed.
      void queryClient.invalidateQueries({ queryKey: [LABELS_KEY] });
    }
  }

  const said = (d: LabelDecision) => (d === "confirmed" ? "Confirmed" : "Rejected");
  const tabs: [View, string, number][] = [
    ["campaigns", "Campaigns", s?.campaigns.proposed ?? 0],
    ["accounts", "Accounts", waiting],
    ["appeals", "Appeals", s?.appeals ?? 0],
  ];

  return (
    <div data-testid="card-labels">
      <div className="border-b border-brand-accent/10 px-5 py-4">
        <h3
          className="text-sm font-bold text-slate-900 dark:text-slate-100"
          style={{ fontFamily: "var(--font-display)" }}
        >
          Labels
        </h3>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          What the labelling service found. Nothing counts until you confirm it here, except a bot tag, which accuses
          nobody. Confirming a campaign labels every account in it, and those that join it later.
        </p>
        {s && (
          <p className="mt-2 text-xs font-medium" data-testid="labels-effect">
            {s.enforced ? "Confirmed scams and impostors score 0. " : "Scores are not changed yet. "}
            {s.public ? "Readers see warnings." : "Readers see no warnings yet."}
          </p>
        )}
      </div>

      <div className="space-y-4 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          {tabs.map(([key, text, n]) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => open({ view: key })}
              className={`${TAB} ${view === key ? "bg-brand-primary text-white" : "text-slate-600 hover:bg-muted dark:text-slate-300"}`}
              data-testid={`labels-view-${key}`}
            >
              {text}
              {n > 0 && ` (${n.toLocaleString()})`}
            </button>
          ))}
          {!appealed && (
            <select
              aria-label="Which ones"
              className={`${SELECT} ml-auto`}
              value={state}
              onChange={(e) => open({ state: e.target.value as LabelState })}
              data-testid="select-label-state"
            >
              <option value="proposed">Waiting</option>
              <option value="confirmed">Confirmed</option>
              <option value="rejected">Rejected</option>
            </select>
          )}
          {view === "accounts" && (
            <select
              aria-label="Label"
              className={SELECT}
              value={label}
              onChange={(e) => open({ label: e.target.value as Label | "" })}
              data-testid="select-label"
            >
              <option value="">Every label</option>
              {(Object.keys(LABEL_CHIP) as Label[]).map((key) => (
                <option key={key} value={key}>
                  {LABEL_CHIP[key].text}
                </option>
              ))}
            </select>
          )}
        </div>

        {query.isLoading && (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </p>
        )}
        {query.isError && <p className="text-sm text-red-600 dark:text-red-400">{words(query.error)}</p>}
        {query.isSuccess && data?.items.length === 0 && (
          <p className="text-sm text-slate-500 dark:text-slate-400" data-testid="labels-empty">
            Nothing here.
          </p>
        )}
        <ul className="space-y-2">
          {view === "campaigns"
            ? campaigns.data?.items.map((row) => (
                <CampaignRow key={row.id} row={row} busy={busy} onDecide={(d) => setAsking({ row, state: d })} />
              ))
            : accounts.data?.items.map((row) => (
                <AccountRow
                  key={`${row.pubkey}:${row.label}`}
                  row={row}
                  busy={busy}
                  onDecide={(d) =>
                    void decide(() => apiClient.decideAccountLabel(row.pubkey, row.label, d), `${said(d)} one account`)
                  }
                />
              ))}
        </ul>
        {(data?.pages ?? 0) > 1 && (
          <div className="flex items-center gap-3 text-sm">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </Button>
            Page {page} of {data?.pages}
            <Button variant="outline" size="sm" disabled={page >= (data?.pages ?? 1)} onClick={() => setPage(page + 1)}>
              Next
            </Button>
          </div>
        )}
      </div>

      {asking && (
        <Dialog open onOpenChange={(o) => !o && setAsking(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {asking.state === "confirmed" ? "Confirm" : asking.row.state === "confirmed" ? "Take back" : "Reject"}{" "}
                this campaign?
              </DialogTitle>
              <DialogDescription>
                {asking.state === "confirmed"
                  ? `About ${asking.row.accounts.toLocaleString()} accounts use these posts. Those with a score are labelled ${LABEL_CHIP[asking.row.label].text.toLowerCase()}, and so is anyone who joins later. Open the posts above first.`
                  : "The labels it gave are taken back. Accounts you decided one by one keep your decision."}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setAsking(null)}>
                Cancel
              </Button>
              <Button
                variant={asking.state === "confirmed" ? "destructive" : "primary"}
                onClick={() => {
                  const { row, state: d } = asking;
                  setAsking(null);
                  void decide(() => apiClient.decideLabelCampaign(row.id, d), `${said(d)} the campaign`);
                }}
                data-testid="button-campaign-sure"
              >
                {asking.state === "confirmed" ? "Label them" : "Take them back"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
