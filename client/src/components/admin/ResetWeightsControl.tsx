import { useState } from "react";
import { Loader2 } from "lucide-react";
import { apiClient } from "@/services/api";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { presetDisplayLabelFromBackend } from "@/services/trustThreshold";

/**
 * Admin action, for troubleshooting misconfigured weights: put one account
 * back on the Default preset and remove its custom weights. An admin cannot
 * edit someone's weights, and the account's algorithm is left as it is.
 * Dialog only: opened from the Users tab's three-dot menu.
 */
export function ResetWeightsControl({
  pubkey,
  open,
  onOpenChange,
}: {
  pubkey: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleReset() {
    setBusy(true);
    setError(null);
    try {
      const done = await apiClient.resetScoreSettings(pubkey);
      onOpenChange(false);
      const was = presetDisplayLabelFromBackend(done.preset_before) ?? done.preset_before;
      toast({
        title: "Weights reset to Default",
        description: `${pubkey.slice(0, 12)}… was on ${was}; ${
          done.had_custom_weights ? "custom weights removed" : "it had no custom weights"
        }.`,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      setError(msg);
      toast({ title: "Reset failed", description: msg, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent onClick={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>Reset weights</DialogTitle>
          <DialogDescription>
            Puts this account back on the Default preset and removes its custom weights. Its algorithm is left as it is.
            The change applies from its next calculation.
          </DialogDescription>
        </DialogHeader>
        <p className="break-all font-mono text-xs text-slate-500 dark:text-slate-400">{pubkey}</p>
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={() => void handleReset()} data-testid="button-confirm-reset-weights">
            {busy && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
            Reset weights
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
