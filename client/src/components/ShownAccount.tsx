import type { ComponentType } from "react";
import { Link } from "wouter";
import { RouteFallback } from "@/components/RouteFallback";
import { PRIMARY_ACTION, SorryFrame } from "@/components/sorry/SorryPage";
import { useShowable } from "@/hooks/useShowable";
import { decodeShareId } from "@/lib/shareId";

/** A page about one account (`/p/:id…`), unless we don't show that account (lib/blockedAccounts). */
export function ShownAccount({ id, page: Page }: { id: string; page: ComponentType }) {
  const shown = useShowable(decodeShareId(id)?.pubkey);
  if (shown === undefined) return <RouteFallback />;
  return shown ? <Page /> : <AccountUnavailable />;
}

/** Says that, and nothing about why: whoever is reading may only have followed a link. */
function AccountUnavailable() {
  return (
    <SorryFrame
      testId="account-unavailable"
      headline="Oops!"
      line="This account isn't available."
      body="There's nothing to show here."
    >
      <div className="mt-6 flex justify-center">
        <Link href="/" className={PRIMARY_ACTION} data-testid="unavailable-home">
          Go home
        </Link>
      </div>
    </SorryFrame>
  );
}
