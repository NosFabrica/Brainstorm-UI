import { useState } from "react";

/**
 * A copy of `value` a control flips ahead of its publish, and that follows `value` whenever it
 * changes. In place of keying the control on the value: the flip itself changes that
 * (lib/listEdits), and a remount forgets that the publish is still out.
 */
export function useOptimistic(value: boolean): [boolean, (next: boolean) => void] {
  const [shown, setShown] = useState(value);
  const [from, setFrom] = useState(value);
  if (from !== value) {
    setFrom(value);
    setShown(value);
  }
  return [shown, setShown];
}
