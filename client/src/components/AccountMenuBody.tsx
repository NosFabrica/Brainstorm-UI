import { useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Search,
  Home,
  Users,
  Copy,
  UserCircle,
  UserPlus,
  HelpCircle,
  LifeBuoy,
  Settings as SettingsIcon,
  Shield,
  LogOut,
  ChevronRight,
  Tag as TagIcon,
  CalendarClock,
  Gauge,
  LayoutDashboard,
  MessageCircle,
  Smartphone,
  ListChecks,
  Newspaper,
  PenLine,
  Bookmark,
} from "lucide-react";
import { FEATURES } from "@/config/featureFlags";
import { Chip } from "@/components/ui/chip";
import { PovToggle } from "@/components/score/TrustScorePov";
import { ShareProfileModal } from "@/components/ShareProfileModal";
import { profileShortLink, useShortLink } from "@/hooks/useShortLink";
import { useSubscription } from "@/hooks/useSubscription";
import { useBillingPlans } from "@/hooks/useBillingPlans";
import { AccountSwitcher } from "@/components/AccountSwitcherPane";
import { copyToClipboard } from "@/lib/clipboard";
import { useToast } from "@/hooks/use-toast";
import { useFinishSetup } from "@/hooks/useFinishSetup";
import { removeAccountFromDevice } from "@/accounts/login-flow";
import { HeldPurchasesWarning } from "@/components/HeldPurchasesWarning";
import { removalLosesKey } from "@/accounts/picker";
import type { BrainstormAccount } from "@/accounts/metadata";
import type { AccountDisplay } from "@/accounts/display";
import { influenceOptions } from "@/services/queries/userReads";
import { SUPPORT_QUERY_KEY, fetchSupport } from "@/services/support";
import { unreadCount } from "@/lib/supportSeen";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { AppKey } from "@/components/AppsLauncher";
import { Nip05Handle } from "@/components/Nip05Check";
import { useInstallApp } from "@/components/InstallApp";
import { hasOwnScores } from "@/lib/ownScores";
import { useKeptScreens } from "@/lib/assistant/screens/kept";

/**
 * Where "add another account" goes. Adding one is an errand, not a destination, so
 * the login page is told where to put them back — and `?add=1` is what stops it
 * bouncing a signed-in arrival straight home before they get there.
 */
function addAccountPath(): string {
  const here = typeof window === "undefined" ? "" : window.location.pathname + window.location.search;
  return here && !here.startsWith("/login") ? `/login?add=1&next=${encodeURIComponent(here)}` : "/login?add=1";
}

export const NAV_TILES: {
  key: AppKey;
  label: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { key: "home", label: "Search", path: "/", icon: Search },
  { key: "dashboard", label: "Dashboard", path: "/dashboard", icon: Home },
  { key: "network", label: "Network", path: "/network", icon: Users },
  { key: "messages", label: "Messages", path: "/messages", icon: MessageCircle },
];

/**
 * Shared account-menu logic + the modals that must live OUTSIDE the dismissable
 * container (a ShareProfileModal / AlertDialog rendered inside a Popover/Drawer
 * would unmount the moment it closes). Both the desktop popover and the mobile
 * bottom sheet consume this so they stay a single source of truth.
 *
 * `close` dismisses the host surface; navigations/invites fire after it.
 */
export function useAccountMenu(user: AccountDisplay, onLogout: () => void, close: () => void) {
  const [, navigate] = useLocation();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [removing, setRemoving] = useState<{ account: BrainstormAccount; isActive: boolean } | null>(null);

  // Own house Web-of-Trust score for the invite card — fetched lazily when the
  // invite sheet opens (cached). Sharing your standing is a credible flex.
  const houseScoreQuery = useQuery({
    ...influenceOptions(user?.pubkey ?? "", "house"),
    enabled: !!user?.pubkey && inviteOpen,
  });

  const inviteUrl = useShortLink({ ...profileShortLink(user?.npub ?? ""), enabled: inviteOpen });

  const onNavigate = (path: string) => {
    close();
    navigate(path);
  };
  const onInvite = () => {
    close();
    setInviteOpen(true);
  };
  // Sign out no longer destroys anything, so it asks nothing — the wall it used to
  // put up has moved onto the act that still does (see the dialog below).
  const onRequestLogout = () => {
    close();
    onLogout();
  };
  const onRequestRemove = (account: BrainstormAccount, isActive: boolean) => {
    close();
    setRemoving({ account, isActive });
  };

  // Removing the Account that was signing leaves the app on a page belonging to an
  // identity this browser no longer holds.
  const remove = (account: BrainstormAccount) => {
    if (removeAccountFromDevice(account)) navigate("/");
  };

  const modals: ReactNode = (
    <>
      <ShareProfileModal
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        invite
        npub={user.npub}
        displayName={user.displayName || "You"}
        picture={user.picture}
        nip05={user.nip05}
        shareUrl={inviteUrl}
        score01={typeof houseScoreQuery.data === "number" ? houseScoreQuery.data : null}
      />

      {/* The wall decision 10 moved off sign-out and onto removal. Whether it says
          "you'll lose this" or "you can add it back" turns on whether the User has
          a copy of this key off this device — not on whether one could be made. */}
      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent data-testid="remove-account-confirm">
          {/* "Save backup" is only honest for the Account that is signing: the
              Settings backup section acts on the Active Account, so offering it
              while removing a different one would back up the wrong key. */}
          {removing && removalLosesKey(removing.account) && removing.isActive ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Save a backup before you remove this account?</AlertDialogTitle>
                <AlertDialogDescription>
                  This account's key lives in this browser and nowhere else. Removing it deletes the key, and without a
                  backup file it can't be recovered, here or anywhere. Saving one takes a few seconds.
                </AlertDialogDescription>
                <HeldPurchasesWarning account={removing.account} />
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel
                  className="text-red-600 hover:text-red-700"
                  onClick={() => {
                    const target = removing;
                    setRemoving(null);
                    if (target) remove(target.account);
                  }}
                  data-testid="remove-anyway"
                >
                  Remove anyway
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    setRemoving(null);
                    navigate("/settings?tab=profile&focus=backup");
                  }}
                  data-testid="remove-save-backup"
                >
                  Save backup
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          ) : (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Remove this account from this device?</AlertDialogTitle>
                <AlertDialogDescription>
                  {removing && removalLosesKey(removing.account)
                    ? "This account's key lives in this browser and nowhere else, and removing it deletes the key. Without a backup file it can't be recovered, here or anywhere."
                    : "Everything this browser holds for it goes, including its npub. Anyone holding the key elsewhere can add it again; nobody else can."}
                </AlertDialogDescription>
                <HeldPurchasesWarning account={removing?.account} />
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep it</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    const target = removing;
                    setRemoving(null);
                    if (target) remove(target.account);
                  }}
                  data-testid="remove-account-confirm-button"
                >
                  Remove
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  return { onNavigate, onInvite, onRequestLogout, onRequestRemove, modals };
}

interface AccountMenuBodyProps {
  user: AccountDisplay;
  isAdmin: boolean;
  /** The four destination tiles. The phone's sheet leaves them out: its bottom bar has them. */
  tiles?: boolean;
  active?: AppKey;
  onNavigate: (path: string) => void;
  onInvite: () => void;
  onRequestLogout: () => void;
  onRequestRemove: (account: BrainstormAccount, isActive: boolean) => void;
  /** Dismiss the host surface — what switching to another Account does. */
  close: () => void;
}

/**
 * The visible account-menu content — identity, primary-destination tiles,
 * grouped links, appearance, admin, and sign out. Presentation only; the host
 * (popover on desktop, bottom sheet on mobile) supplies the surface.
 *
 * The identity card is also the way into the account switcher, which replaces
 * everything here rather than appearing beneath it: both hosts are already at
 * their height budget, and a list under the card would grow with the number of
 * Accounts a device holds.
 */
export function AccountMenuBody({
  user,
  isAdmin,
  tiles = true,
  active,
  onNavigate,
  onInvite,
  onRequestLogout,
  onRequestRemove,
  close,
}: AccountMenuBodyProps) {
  const { toast } = useToast();
  // Pitch only to someone we KNOW is free: a read that's out or failed isn't "no plan".
  const { isFree } = useSubscription();
  const { billingAvailable, solePurchasableName } = useBillingPlans();
  const [pane, setPane] = useState<"menu" | "switcher">("menu");
  // Unread support replies light the Support row's dot. Cheap: the query is
  // shared with /support and only fires while the menu is open.
  const supportQuery = useQuery({
    queryKey: SUPPORT_QUERY_KEY,
    queryFn: fetchSupport,
    staleTime: 30_000,
    retry: false,
  });
  const supportUnread = unreadCount("user", supportQuery.data?.tickets ?? []);
  // The identity line's handle — checked against its domain by Nip05Handle.
  const rawNip05 = user.nip05?.trim();
  // Same gate every other PovToggle uses: you need a finished calculation
  // before "my perspective" means anything. Without it the control renders as
  // an honest single Brainstorm chip rather than a switch that does nothing.
  const calcDone = hasOwnScores(user.pubkey);
  // Built in the chat and kept: a row once there is one to open.
  const screens = useKeptScreens(user.pubkey);
  const canPersonalize = !!user.pubkey && calcDone;

  if (pane === "switcher") {
    return (
      <AccountSwitcher
        onBack={() => setPane("menu")}
        onSwitched={() => {
          setPane("menu");
          close();
        }}
        onRequestRemove={(account, isActive) => {
          setPane("menu");
          onRequestRemove(account, isActive);
        }}
        onAddAccount={() => {
          setPane("menu");
          onNavigate(addAccountPath());
        }}
      />
    );
  }

  return (
    <div className="relative">
      {/* Identity card — and the switcher's trigger */}
      <div className="px-3 pb-3 pt-4">
        <button
          type="button"
          onClick={() => setPane("switcher")}
          className="-mx-1 flex w-full items-center gap-3 rounded-xl px-1 py-1 text-left outline-none transition-colors hover:bg-white/60 focus-visible:ring-2 focus-visible:ring-brand-accent/40 dark:hover:bg-white/[0.08]"
          data-testid="button-switch-account"
        >
          <span className="block shrink-0 rounded-full bg-gradient-to-tr from-brand-deep via-brand-accent to-brand-deep p-[2px]">
            <Avatar className="h-11 w-11">
              <AvatarImage src={user.picture} alt={user.displayName || "User"} className="object-cover" />
              <AvatarFallback className="bg-white font-bold text-[#0A0E18]">
                {user.displayName?.charAt(0)?.toUpperCase() || "U"}
              </AvatarFallback>
            </Avatar>
          </span>
          <span className="min-w-0 flex-1">
            <span
              className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100"
              data-testid="text-menu-name"
            >
              {user.displayName || "Anonymous"}
            </span>
            <Nip05Handle
              nip05={rawNip05}
              pubkey={user.pubkey}
              className="mt-0.5 flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300"
              iconClassName="h-3.5 w-3.5 shrink-0 text-brand-primary dark:text-brand-link"
              testId="text-menu-nip05"
            />
            <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">Switch account</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
        </button>
        {/* Outside the trigger: a button inside a button is not a thing, and the
            npub is the one part of this card that isn't about switching. */}
        <button
          type="button"
          className="ml-[3.75rem] mt-1 flex items-center gap-1 text-xs text-slate-500 transition-colors hover:text-brand-deep dark:text-slate-400 dark:hover:text-brand-link"
          onClick={() => {
            void copyToClipboard(user.npub).then((ok) =>
              toast(
                ok
                  ? { title: "Copied!", description: "npub copied to clipboard" }
                  : { title: "Couldn't copy", description: "Copy the npub by hand.", variant: "destructive" },
              ),
            );
          }}
          data-testid="button-copy-npub"
        >
          <span className="font-mono" data-testid="text-menu-npub">
            {user.npub.slice(0, 14)}…
          </span>
          <Copy className="h-3 w-3 shrink-0" />
        </button>
        <button
          type="button"
          data-to={`/p/${user.npub}`}
          onClick={() => onNavigate(`/p/${user.npub}`)}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-full border border-slate-300/70 bg-white/50 px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:border-brand-accent/40 hover:bg-white/80 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-100 dark:hover:bg-white/[0.12]"
          data-testid="dropdown-view-profile"
        >
          <UserCircle className="h-4 w-4" /> View profile
        </button>
      </div>

      {/* Trust perspective — a LENS, not a preference.

          It first shipped down beside Appearance, and that was the wrong shelf:
          a theme changes how the app looks, this changes what every number on
          screen MEANS. Sitting them together as two segmented rows told people
          they were the same kind of choice. It belongs with identity — "whose
          eyes am I looking through" — and above the destination tiles, because
          you pick the lens and then everything you navigate to obeys it.

          Presented exactly like the homepage pill, down to the "What is this?"
          link and the absence of a label. The team's actual confusion was not
          knowing whether the two controls were the same switch; identical
          treatment answers that on sight, and they ARE the same component over
          the same store, so they cannot disagree.

          Same placement on desktop and mobile. A bottom sheet rewards putting
          frequent actions low, but this is set-and-forget — discoverability
          beats reach, and one order means nothing to keep in sync. */}
      {canPersonalize && (
        <div className="px-3 pb-3" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <PovToggle canPersonalize avatarUrl={user.picture} className="w-full justify-center" />
          <button
            type="button"
            data-to="/personalization"
            onClick={() => onNavigate("/personalization")}
            className="mt-1.5 block w-full rounded text-center text-[11px] text-brand-link transition-colors hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40"
            data-testid="menu-pov-learn-more"
          >
            What is this?
          </button>
        </div>
      )}

      {/* "Your tags" — a page ABOUT you, so it sits with identity rather than
          down in the Invite / Help / Settings utilities group where it started.

          It arrived as one half of a Profile | Your tags pair, and upstream
          dropped the other half because the identity card had become the link to
          your public profile. Here that card is the account switcher's trigger
          instead — multi-account needs a way in, and it is the obvious one — so
          "View profile" stays above and this sits beside it. */}
      <div className="px-3 pb-3">
        <button
          type="button"
          data-to="/tags/mine"
          onClick={() => onNavigate("/tags/mine")}
          className="flex w-full items-center justify-center gap-1.5 rounded-full border border-slate-300/70 bg-white/50 px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:border-brand-accent/40 hover:bg-white/80 dark:border-white/15 dark:bg-white/[0.06] dark:text-slate-100 dark:hover:bg-white/[0.12]"
          data-testid="dropdown-my-tags"
        >
          <TagIcon className="h-4 w-4 shrink-0" /> Your tags
        </button>
      </div>

      {/* Primary destinations as tiles */}
      {tiles && (
        <div className="grid grid-cols-4 gap-2 px-3 pb-3">
          {NAV_TILES.map((t) => {
            const Icon = t.icon;
            const isActive = active === t.key;
            return (
              <button
                key={t.key}
                type="button"
                data-to={t.path}
                onClick={() => onNavigate(t.path)}
                className={
                  "flex flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-3 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-accent/50 " +
                  (isActive
                    ? "border-brand-accent/40 bg-brand-primary/[0.10] ring-1 ring-inset ring-brand-primary/25 dark:bg-brand-primary/25"
                    : "border-white/60 bg-white/[0.55] hover:bg-white/80 dark:border-white/10 dark:bg-white/[0.06] dark:hover:bg-white/[0.12]")
                }
                data-testid={`account-nav-${t.key}`}
              >
                <Icon
                  className={
                    "h-5 w-5 " +
                    (isActive ? "text-brand-primary dark:text-brand-link" : "text-slate-500 dark:text-slate-300")
                  }
                />
                <span
                  className={
                    "text-[11px] font-medium leading-none " +
                    (isActive ? "text-brand-deep dark:text-brand-link" : "text-slate-600 dark:text-slate-200")
                  }
                >
                  {t.label}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <MenuDivider />

      {/* Ordered by whose interest each row serves, theirs first. A menu that
          opens with our asks (invite, upgrade) reads as serving us — fatal in a
          trust product. So: the user's own state first, then the one offer,
          then growth, then utilities.

          0. The Observer — today's paper, written from the user's own web of
             trust by their own AI. Theirs before anything else, and above
             Insights so the Insights → Get Priority pair below stays adjacent.
          1. Insights — the thing you CHECK, and the most-opened row here. Also
             the only always-on door to the account page: the dashboard link is
             11px and gated behind NIP-85 activation.
          2. Get Priority — directly under Insights on purpose: Insights shows
             the fact (your schedule, your staleness), this row is the response.
             Fact-then-offer, the same adjacency the whole branch uses. Hidden
             for payers — no "Billing" twin either; payers read their plan on
             Insights and change it in Settings → Billing.
          3. Invite friends — the growth loop, and stronger AFTER someone has
             engaged with their own standing than as a cold opener.
          4. Account setup, Settings, then Help — utilities live at the bottom
             by convention, ordered by frequency. Account setup sits with
             Settings: both are about the account itself, and it's the way back
             to /setup once the header pill has gone — until nothing remains. */}
      <div className="p-1.5">
        <MenuRow
          icon={Newspaper}
          label="The Observer"
          to="/front-page"
          onClick={() => onNavigate("/front-page")}
          testId="dropdown-front-page"
        />
        {FEATURES.chatScreens && screens.length > 0 && (
          <MenuRow
            icon={LayoutDashboard}
            label="Your screens"
            to="/screens"
            onClick={() => onNavigate("/screens")}
            testId="dropdown-screens"
          />
        )}
        {FEATURES.saves && (
          <MenuRow
            icon={Bookmark}
            label="Saved"
            to="/saved"
            onClick={() => onNavigate("/saved")}
            testId="dropdown-saved"
          />
        )}
        {FEATURES.articles && (
          <MenuRow
            icon={PenLine}
            label="Create"
            to="/create"
            onClick={() => onNavigate("/create")}
            testId="dropdown-create"
          />
        )}
        <MenuRow
          icon={Gauge}
          label="Insights"
          to="/insights"
          onClick={() => onNavigate("/insights")}
          testId="dropdown-insights"
        />
        {isFree && billingAvailable !== false && (
          // NOT a lightning bolt. On a Nostr client ⚡ means zaps and Lightning,
          // and plans are billed by card — the icon implied a payment rail we
          // haven't wired. A calendar-clock says what a plan actually is: a
          // recalculation schedule.
          //
          // The label names the policy only when exactly one thing is on sale;
          // with several, naming one would be picking a favourite in a menu row.
          <MenuRow
            icon={CalendarClock}
            label={solePurchasableName ? `Get ${solePurchasableName}` : "See plans"}
            to="/pricing"
            onClick={() => onNavigate("/pricing")}
            testId="dropdown-get-priority"
          />
        )}
        <MenuRow icon={UserPlus} label="Invite friends" onClick={onInvite} testId="dropdown-invite" />
        <AccountSetupRow onNavigate={onNavigate} />
        <MenuRow
          icon={SettingsIcon}
          label="Settings"
          to="/settings"
          onClick={() => onNavigate("/settings")}
          testId="dropdown-settings"
        />
        <InstallAppRow close={close} />
        <MenuRow
          icon={HelpCircle}
          label="Help & FAQ"
          to="/faq"
          onClick={() => onNavigate("/faq")}
          testId="dropdown-faq"
        />
        <MenuRow
          icon={LifeBuoy}
          label="Support"
          to="/support"
          onClick={() => onNavigate("/support")}
          testId="dropdown-support"
          dot={supportUnread > 0}
        />
      </div>

      {/* Theme lives on Settings › Profile › Appearance, with every other setting;
          the menu's duplicate row went (2026-11-02), a band shorter on a phone. */}

      {isAdmin && (
        <div className="px-3 pb-2 pt-1">
          <button
            type="button"
            data-to="/admin"
            onClick={() => onNavigate("/admin")}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-primary px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-primary-hover"
            data-testid="dropdown-admin"
          >
            <Shield className="h-4 w-4" /> Admin Dashboard
          </button>
        </div>
      )}

      <MenuDivider />

      {/* Sign out stays panel-level and acts on the Active Account — it's "me, now".
          Adding and removing Accounts are the switcher's job. */}
      <div className="p-1.5">
        <MenuRow icon={LogOut} label="Sign out" onClick={onRequestLogout} tone="danger" testId="dropdown-logout" />
      </div>
    </div>
  );
}

// 8%/10% read as a smudge rather than a rule on this frosted surface, especially
// over a bright wallpaper. ~16% looks deliberate in both themes without becoming
// a hard border.
function MenuDivider() {
  return <div className="mx-3 border-t border-slate-900/[0.16] dark:border-white/[0.16]" />;
}

/**
 * /setup, always. While required steps are left it counts them in the header
 * pill's amber; once they're done it is the one place optional steps (messages)
 * are counted — muted, and only here, never as a dot on the avatar.
 */
function AccountSetupRow({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { remaining, optionalRemaining } = useFinishSetup();
  // A to-do, not a fixture: once nothing remains, required or optional, the row
  // goes, as the header pill, the dashboard card and the count do. /setup stays.
  if (remaining <= 0 && optionalRemaining <= 0) return null;
  const count =
    remaining > 0 ? (
      <Chip tone="amber" size="sm" className="tabular-nums" data-testid="dropdown-account-setup-count">
        {remaining} {remaining === 1 ? "step" : "steps"} left
      </Chip>
    ) : optionalRemaining > 0 ? (
      <Chip tone="slate" size="sm" className="tabular-nums" data-testid="dropdown-account-setup-count">
        {optionalRemaining} optional {optionalRemaining === 1 ? "step" : "steps"}
      </Chip>
    ) : null;
  return (
    <MenuRow
      icon={ListChecks}
      label="Account setup"
      to="/setup"
      onClick={() => onNavigate("/setup")}
      testId="dropdown-account-setup"
      badge={count}
    />
  );
}

/** "Install the app", where this browser can — never inside the installed app itself. */
function InstallAppRow({ close }: { close: () => void }) {
  const { offer, install } = useInstallApp();
  if (!offer) return null;
  return (
    <MenuRow
      icon={Smartphone}
      label="Install the app"
      onClick={() => {
        close();
        install();
      }}
      testId="dropdown-install-app"
    />
  );
}

function MenuRow({
  icon: Icon,
  label,
  to,
  onClick,
  tone = "default",
  testId,
  dot = false,
  badge,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  /** Where it goes, where it goes somewhere: that page's code is fetched as it is reached for (lib/linkIntent). */
  to?: string;
  onClick: () => void;
  tone?: "default" | "danger";
  testId?: string;
  /** Attention dot after the label — e.g. an unread support reply. */
  dot?: boolean;
  /** A small count at the row's end — e.g. setup steps left. */
  badge?: ReactNode;
}) {
  const toneCls =
    tone === "danger"
      ? "text-red-600 dark:text-red-400 hover:bg-red-500/10 dark:hover:bg-red-500/15"
      : "text-slate-700 dark:text-slate-200 hover:bg-white/70 dark:hover:bg-white/[0.08]";
  return (
    <button
      type="button"
      data-to={to}
      onClick={onClick}
      className={
        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-accent/40 " +
        toneCls
      }
      data-testid={testId}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span>{label}</span>
      {badge && <span className="ml-auto flex shrink-0">{badge}</span>}
      {dot && (
        <span
          className="ml-auto h-2 w-2 shrink-0 rounded-full bg-brand-accent"
          aria-label="New activity"
          data-testid={testId ? `${testId}-dot` : undefined}
        />
      )}
    </button>
  );
}
