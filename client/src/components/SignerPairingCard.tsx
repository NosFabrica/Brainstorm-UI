import { Radio, X } from "lucide-react";
import { useLocation } from "wouter";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

/**
 * At load, for an account whose signer app can no longer be reached where it was paired
 * (hooks/useSignerNeedsPairing): signing in again pairs it afresh. Nothing else fixes it,
 * and without it every signature times out with no reason given.
 */
export function SignerPairingCard({ onDismiss }: { onDismiss: () => void }) {
  const [, setLocation] = useLocation();

  return (
    <Card className="mx-auto mt-4 flex w-full max-w-3xl items-center gap-3 px-4 py-3" data-testid="card-signer-pairing">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-brand-accent/20 bg-brand-accent/10 text-brand-deep">
        <Radio className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-foreground">Connect your signer app again</p>
        <p className="text-[13px] leading-snug text-muted-foreground">
          Brainstorm can no longer reach it where you paired it. Sign in again to keep publishing. You can still read
          until you do.
        </p>
      </div>
      <Button
        type="button"
        size="sm"
        // `?add=1`: the sign-in page sends a signed-in visitor straight back without it.
        onClick={() => setLocation("/login?add=1")}
        className="shrink-0"
        data-testid="button-signer-pairing"
      >
        Sign in again
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="shrink-0 text-muted-foreground"
        data-testid="button-signer-pairing-dismiss"
      >
        <X className="h-4 w-4" />
      </Button>
    </Card>
  );
}
