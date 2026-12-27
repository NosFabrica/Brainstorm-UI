import { useState } from "react";
import { nip19 } from "nostr-tools";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiClient, CASE_REF, type BlockedPubkey } from "@/services/api";
import { parseAccount, zeroState, type ZeroState } from "../compromised/compromisedForm";

const BLOCKED_KEY = ["/api/admin/blocked"];

const STATE_CHIP: Record<ZeroState, { tone: "success" | "warning" | "danger" | "neutral"; label: string }> = {
  complete: { tone: "success", label: "Zeroed" },
  incomplete: { tone: "warning", label: "Incomplete, retrying" },
  failed: { tone: "danger", label: "Failed, retrying" },
  pending: { tone: "neutral", label: "Zeroing…" },
};

const short = (hex: string) => {
  const npub = nip19.npubEncode(hex);
  return `${npub.slice(0, 12)}…${npub.slice(-6)}`;
};
const words = (err: unknown) => (err instanceof Error ? err.message : "Unknown error");

/**
 * Accounts Brainstorm doesn't show. By key only: no name, picture or link to the
 * profile, so working on this list never puts what they published on screen.
 */
export function BlockedCard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [account, setAccount] = useState("");
  const [caseRef, setCaseRef] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [unblocking, setUnblocking] = useState<BlockedPubkey | null>(null);
  const query = useQuery({
    queryKey: BLOCKED_KEY,
    queryFn: () => apiClient.listBlocked(),
    refetchInterval: (q) => (q.state.data?.some((r) => zeroState(r) === "pending") ? 4000 : false),
  });
  const rows = query.data ?? [];
  const pubkey = parseAccount(account.trim());
  const reference = caseRef.trim();
  const badRef = reference !== "" && !CASE_REF.test(reference);

  async function run(key: string, action: () => Promise<unknown>, done: string, failed: string) {
    setBusy(key);
    try {
      await action();
      toast({ title: done, description: short(key) });
      return true;
    } catch (err) {
      toast({ title: failed, description: words(err), variant: "destructive" });
      return false;
    } finally {
      setBusy(null);
      // Also after a failure: one that timed out may have landed.
      void queryClient.invalidateQueries({ queryKey: BLOCKED_KEY });
    }
  }

  async function block() {
    if (!pubkey || badRef) return;
    const landed = await run(
      pubkey,
      () => apiClient.blockAccount(pubkey, reference || undefined),
      "Blocked",
      "Couldn't block the account",
    );
    if (!landed) return;
    setAccount("");
    setCaseRef("");
  }

  return (
    <div data-testid="card-blocked">
      <div className="border-b border-brand-accent/10 px-5 py-4">
        <h3
          className="text-sm font-bold text-slate-900 dark:text-slate-100"
          style={{ fontFamily: "var(--font-display)" }}
        >
          Blocked Accounts
        </h3>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Accounts Brainstorm doesn't show. Every Observer's score for one goes to 0, and nothing it follows, mutes or
          reports counts. Readers see only "This account isn't available", and the list is not public. Relays still hold
          its posts until each one bans it.
        </p>
      </div>

      <div className="space-y-6 px-5 py-4">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void block();
          }}
        >
          <div className="min-w-64 flex-1 space-y-1">
            <Label htmlFor="blocked-account">Account (npub or hex)</Label>
            <Input
              id="blocked-account"
              value={account}
              onChange={(e) => setAccount(e.target.value)}
              autoComplete="off"
              data-testid="input-blocked-account"
            />
          </div>
          <div className="w-48 space-y-1">
            <Label htmlFor="blocked-case">Case number (optional)</Label>
            <Input
              id="blocked-case"
              value={caseRef}
              onChange={(e) => setCaseRef(e.target.value)}
              autoComplete="off"
              data-testid="input-blocked-case"
            />
          </div>
          <Button type="submit" disabled={!pubkey || badRef || busy !== null} data-testid="button-block">
            Block account
          </Button>
          {account.trim() !== "" && !pubkey && (
            <p className="basis-full text-sm text-red-600 dark:text-red-400">That isn't an npub or hex key.</p>
          )}
          {badRef && (
            <p className="basis-full text-sm text-red-600 dark:text-red-400">
              A case number only: up to 40 letters, digits, spaces, # - _. No links or event ids.
            </p>
          )}
        </form>

        <div className="space-y-2">
          {query.isLoading && (
            <p className="flex items-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </p>
          )}
          {query.isError && <p className="text-sm text-red-600 dark:text-red-400">{words(query.error)}</p>}
          {query.isSuccess && rows.length === 0 && (
            <p className="text-sm text-slate-500 dark:text-slate-400" data-testid="blocked-empty">
              No account is blocked.
            </p>
          )}
          {rows.map((row) => {
            const state = STATE_CHIP[zeroState(row)];
            return (
              <div
                key={row.pubkey}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-border px-4 py-3"
                data-testid={`blocked-row-${row.pubkey}`}
              >
                <span className="font-mono text-sm">{short(row.pubkey)}</span>
                {row.case_ref && <span className="text-sm text-slate-500 dark:text-slate-400">{row.case_ref}</span>}
                <Chip tone={state.tone}>{state.label}</Chip>
                <span className="ml-auto flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() =>
                      void run(
                        row.pubkey,
                        () => apiClient.blockAccount(row.pubkey),
                        "Zeroing again",
                        "Couldn't zero again",
                      )
                    }
                    data-testid="button-blocked-rezero"
                  >
                    <RefreshCw className="mr-1 h-3.5 w-3.5" /> Zero again
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => setUnblocking(row)}
                    data-testid="button-unblock"
                  >
                    <Trash2 className="mr-1 h-3.5 w-3.5" /> Unblock
                  </Button>
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {unblocking && (
        <Dialog open onOpenChange={(open) => !open && setUnblocking(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Unblock {short(unblocking.pubkey)}?</DialogTitle>
              <DialogDescription>
                Brainstorm shows it again. Its scores come back with each Observer's next runs.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setUnblocking(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  const { pubkey: key } = unblocking;
                  setUnblocking(null);
                  void run(key, () => apiClient.unblockAccount(key), "Unblocked", "Couldn't unblock the account");
                }}
                data-testid="button-confirm-unblock"
              >
                Unblock
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
