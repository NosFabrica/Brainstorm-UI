/** Whether the side menu of the chat's own page is folded to its icons: how this browser was left. */
import { useState } from "react";

const KEY = "brainstorm_chats_folded";

export function useChatsFolded(): [folded: boolean, turn: () => void] {
  const [folded, setFolded] = useState(() => {
    try {
      return localStorage.getItem(KEY) === "1";
    } catch {
      return false;
    }
  });
  const turn = () => {
    setFolded(!folded);
    try {
      if (folded) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, "1");
    } catch {
      // No storage to remember it in: it holds until the page is left.
    }
  };
  return [folded, turn];
}
