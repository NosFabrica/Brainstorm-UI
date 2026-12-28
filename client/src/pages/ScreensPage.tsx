/**
 * The screens an Account kept from the chat (lib/assistant/screens/kept): all of them at /screens,
 * and one at /screens/:id, run as it is opened. No model is asked for either.
 */
import { useState } from "react";
import { UpLink } from "@/components/UpLink";
import { Link, Redirect, useLocation, useParams } from "wouter";
import { ArrowLeft, LayoutDashboard, Trash2 } from "lucide-react";
import { logout } from "@/accounts/login-flow";
import { usePageActs } from "@/components/acts/usePageActs";
import { AppHeader } from "@/components/AppHeader";
import { Footer } from "@/components/Footer";
import { ScreenPane } from "@/components/screens/ScreenPane";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { removeScreen, useKeptScreens, type KeptScreen } from "@/lib/assistant/screens/kept";
import type { ScreenSource } from "@/lib/assistant/screens/screens";
import type { ScreenRun } from "@/lib/assistant/screens/view";
import { pageWidth } from "@/lib/pageWidth";
import { cn } from "@/lib/utils";

const TITLE = "text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100";

function OneScreen({ me, kept }: { me: string; kept: KeptScreen }) {
  // As it is now set, which is the person's to keep or not.
  const [now, setNow] = useState<{ screen: ScreenSource; run: ScreenRun | null }>({ screen: kept, run: null });
  const [, navigate] = useLocation();
  const { acts, dialog } = usePageActs(me, kept.id);
  return (
    <>
      <UpLink
        href="/screens"
        className="mb-6 inline-flex items-center gap-2 rounded text-sm text-slate-500 hover:text-brand-deep dark:text-slate-400 dark:hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden /> Your screens
      </UpLink>
      <h1 className={cn(TITLE, "mb-4")}>{kept.title}</h1>
      <ScreenPane
        me={me}
        screen={now.screen}
        run={now.run}
        onRan={(run, values) => setNow((was) => ({ screen: { ...was.screen, values }, run }))}
        acts={acts}
        autoRun
        aside={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (removeScreen(me, kept.id)) navigate("/screens");
            }}
            data-testid="screen-remove"
          >
            <Trash2 className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Remove
          </Button>
        }
      />
      {dialog}
    </>
  );
}

export default function ScreensPage() {
  const user = useActiveAccountDisplay();
  const { id } = useParams<{ id?: string }>();
  const me = user?.pubkey ?? null;
  const screens = useKeptScreens(me);
  const one = id ? screens.find((s) => s.id === id) : undefined;
  if (me && id && !one) return <Redirect to="/screens" replace />;
  return (
    <div className="flex min-h-page flex-col bg-background text-foreground">
      {user && <AppHeader user={user} onLogout={() => logout()} />}
      <main className={cn(pageWidth("standard"), "flex-1 py-8")} data-testid="page-screens">
        {me && one ? (
          <OneScreen key={`${me}:${one.id}`} me={me} kept={one} />
        ) : (
          <>
            <h1 className={TITLE}>Your screens</h1>
            <p className="mb-6 mt-1 text-sm text-slate-500 dark:text-slate-400">
              Screens you made in the chat. They're kept in this browser.
            </p>
            {screens.length ? (
              <ul className="space-y-2">
                {screens.map((s) => (
                  <li key={s.id}>
                    <Link href={`/screens/${s.id}`} data-testid="screen-kept">
                      <Card className="p-4 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                        {s.title}
                      </Card>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={LayoutDashboard}
                title="No screens yet"
                description="Ask the chat for one, such as “trending posts, but only from people I don't follow”, and press Keep."
              />
            )}
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}
