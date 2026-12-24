import { useState, type ReactNode } from "react";
import { useActiveAccount } from "applesauce-react/hooks";

/**
 * App-wide parts that only a signed-in reader needs: drawn, and their code
 * fetched, once an account is active. They stay when it signs out, to see it go:
 * that is how PrintJobHost cancels a print the account had running.
 */
export function SinceSignIn({ children }: { children: ReactNode }) {
  const signedIn = !!useActiveAccount();
  const [since, setSince] = useState(signedIn);
  if (signedIn && !since) setSince(true);
  return since ? <>{children}</> : null;
}
