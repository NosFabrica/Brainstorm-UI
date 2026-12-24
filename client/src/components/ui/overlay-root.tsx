import * as React from "react";
import { useBackToClose } from "@/hooks/useBackToClose";

interface OverlayRootProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/**
 * A dialog root (Radix's Dialog and AlertDialog, vaul's Drawer) that the browser's Back
 * closes, instead of leaving the page behind it. Asked the way Escape asks: through
 * `onOpenChange`, which a dialog busy saving may still refuse.
 */
export function closesOnBack<P extends OverlayRootProps>(Root: React.ComponentType<P>) {
  function OverlayRoot(props: P) {
    const { open, defaultOpen = false, onOpenChange } = props;
    const [own, setOwn] = React.useState(defaultOpen);
    const isOpen = open ?? own;
    const change = (next: boolean) => {
      if (open === undefined) setOwn(next);
      onOpenChange?.(next);
    };
    useBackToClose(isOpen, () => change(false));
    return <Root {...props} open={isOpen} onOpenChange={change} />;
  }
  OverlayRoot.displayName = Root.displayName ?? "OverlayRoot";
  return OverlayRoot;
}
