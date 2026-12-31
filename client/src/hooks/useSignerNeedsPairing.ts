import { useEffect, useState } from "react";
import { useActiveAccount } from "applesauce-react/hooks";

import { RemoteAccount } from "@/accounts/remote-signer";
import { signerIsUnreachable } from "@/accounts/signer-reach";

/**
 * True when the Active Account signs through a remote signer whose pairing can no
 * longer reach it (accounts/signer-reach). False until that is known, and for every
 * other kind of account.
 */
export function useSignerNeedsPairing(): boolean {
  const account = useActiveAccount();
  const relays = account instanceof RemoteAccount ? account.signer.relays.join(",") : "";
  const [unreachable, setUnreachable] = useState(false);

  useEffect(() => {
    let current = true;
    setUnreachable(false);
    if (relays) void signerIsUnreachable(relays.split(",")).then((answer) => current && setUnreachable(answer));
    return () => {
      current = false;
    };
  }, [relays]);

  return unreachable;
}
