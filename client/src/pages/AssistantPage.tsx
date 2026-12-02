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
 * Whose assistant it is rides on the Session: the admin claim is minted with
 * the token (accounts/session). While a token is renewed there is none, so
 * there is no saying yet, and the page waits and isn't given up. A Session
 * that can't be renewed is the app's to answer (services/api `handleUnauthorized`).
 */
import { Redirect } from "wouter";
import { logout } from "@/accounts/login-flow";
import { AppHeader } from "@/components/AppHeader";
import { RouteFallback } from "@/components/RouteFallback";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useAssistantPage } from "@/hooks/useAssistantPage";
import { useHasSession } from "@/hooks/useHasSession";

export default function AssistantPage() {
  const user = useActiveAccountDisplay();
  const assistant = useAssistantPage();
  const hasSession = useHasSession();
  if (!assistant) return hasSession ? <Redirect to="/dashboard" replace /> : <RouteFallback />;
  return (
    <div className="flex h-[calc(100dvh-var(--bs-bottom-chrome,0px))] flex-col bg-background text-foreground">
      {user && <AppHeader user={user} onLogout={() => logout()} layout="app" />}
      <main ref={assistant.hold} className="min-h-0 flex-1" data-testid="page-assistant" />
    </div>
  );
}
