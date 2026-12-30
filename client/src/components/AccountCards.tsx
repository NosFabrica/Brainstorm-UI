import { useState } from "react";

import { BackupReminder } from "@/components/BackupReminder";
import { DeferredSessionCard } from "@/components/DeferredSession";
import { SignerPairingCard } from "@/components/SignerPairingCard";
import { useActiveAccount } from "applesauce-react/hooks";

import { useDeferredSession } from "@/hooks/useDeferredSession";
import { useSignerNeedsPairing } from "@/hooks/useSignerNeedsPairing";

/** Keyed on the Account: the strip's per-account state must not outlive it. */
export function AccountCards() {
  const account = useActiveAccount();
  return <AccountCardsFor key={account?.id ?? "anon"} />;
}

/**
 * At most one nudge. A signer that can't be reached comes first: an unlock needs its
 * signature. Unlock wins over the backup nag because it blocks data now, where the nag
 * is about future risk and returns in a couple of days regardless.
 */
function AccountCardsFor() {
  const deferred = useDeferredSession();
  const needsPairing = useSignerNeedsPairing();
  const [unlockDismissed, setUnlockDismissed] = useState(false);
  const [pairingDismissed, setPairingDismissed] = useState(false);

  if (needsPairing && !pairingDismissed) {
    return <SignerPairingCard onDismiss={() => setPairingDismissed(true)} />;
  }

  if (deferred && !unlockDismissed) {
    return <DeferredSessionCard onDismiss={() => setUnlockDismissed(true)} />;
  }

  // The post-signup setup card used to render here too — the header's
  // FinishSetupBanner and the /setup checklist replaced every nudge it made,
  // so nothing setup-shaped sits under the search bar anymore.
  return <BackupReminder />;
}
