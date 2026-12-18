/**
 * The Brainstorm Assistant, full size (/assistant): the conversation with
 * room to read in, and the Account's other conversations beside it. One
 * screen tall, as Messages is, with the message box at its foot.
 *
 * The page is the frame. What draws in it is the assistant itself, supplied
 * from the app's root (hooks/useAssistantPage, ADR 0007): the same one the
 * drawer on every other page shows, so a conversation started there goes on
 * here. Someone with no assistant has nothing to see here.
 *
 * On a phone it is held to what shows above the keyboard while the message
 * box has focus, as Messages is (hooks/useKeyboardViewport): iOS scrolls a
 * one-screen page off the top otherwise.
 *
 * Whose assistant it is rides on the Session: the admin claim is minted with
 * the token (accounts/session). While a token is renewed there is none, so
 * for someone who had the assistant a moment ago there is no saying yet, and
 * the page waits. Not for ever: a Session that isn't back after a while is
 * the dashboard's to speak of. Someone who came with neither had nothing
 * here to wait for.
 */
import { useEffect, useRef, useState } from "react";
import { Redirect } from "wouter";
import { logout } from "@/accounts/login-flow";
import { SESSION_SIGN_TIMEOUT_MS } from "@/accounts/session";
import { AppHeader } from "@/components/AppHeader";
import { RouteFallback } from "@/components/RouteFallback";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useAssistantPage } from "@/hooks/useAssistantPage";
import { useEditingText } from "@/hooks/useEditingText";
import { useHasSession } from "@/hooks/useHasSession";
import { useKeyboardViewport } from "@/hooks/useKeyboardViewport";
import { cn } from "@/lib/utils";

/**
 * How long a Session being renewed is waited for: a signer may be asking the person to approve
 * it, and has as long as a signing has, so the page isn't given up while they still can.
 */
const RENEWAL_WAIT_MS = SESSION_SIGN_TIMEOUT_MS + 5_000;

export default function AssistantPage() {
  const user = useActiveAccountDisplay();
  const assistant = useAssistantPage();
  const hasSession = useHasSession();
  // The assistant was here on this visit: gone with the Session, it is likely back with it.
  const [had, setHad] = useState(false);
  useEffect(() => {
    if (assistant) setHad(true);
  }, [assistant]);
  const renewing = !assistant && had && !hasSession;
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!renewing) return setGaveUp(false);
    const wait = setTimeout(() => setGaveUp(true), RENEWAL_WAIT_MS);
    return () => clearTimeout(wait);
  }, [renewing]);
  // Typing on a phone: held to the space above the keyboard, which iOS scrolls the page under.
  const editing = useEditingText();
  const page = useRef<HTMLDivElement>(null);
  // Only while the page is drawn: one that comes back under a field that kept its focus is held anew.
  useKeyboardViewport(editing && !!assistant, page);
  if (!assistant) return renewing && !gaveUp ? <RouteFallback /> : <Redirect to="/dashboard" replace />;
  return (
    <div
      ref={page}
      className={cn(
        "flex flex-col bg-background text-foreground",
        // The phone's tab bar steps aside while a field has focus and keeps its share of the bottom
        // chrome (MobileTabBar): the page takes that share back, or it's an empty band under the
        // message box. As pages/MessagesPage has it.
        editing
          ? "mb-[calc(-1*var(--bs-chrome-tabbar,0px))] h-[calc(100dvh-var(--bs-bottom-chrome,0px)+var(--bs-chrome-tabbar,0px))]"
          : "h-[calc(100dvh-var(--bs-bottom-chrome,0px))]",
      )}
    >
      {user && <AppHeader user={user} onLogout={() => logout()} layout="app" />}
      <main ref={assistant.hold} className="min-h-0 flex-1" data-testid="page-assistant" />
    </div>
  );
}
