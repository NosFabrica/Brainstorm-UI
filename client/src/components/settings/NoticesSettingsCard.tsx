/** Settings › Messages: whether this device shows replies, comments, quotes and mentions outside the page. */
import { Bell } from "lucide-react";
import { ToggleRow, useDeviceNotifications } from "@/components/settings/deviceNotifications";
import { Card } from "@/components/ui/card";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { setNoticePrefs, useNoticePrefs } from "@/lib/noticePrefs";

export function NoticesSettingsCard() {
  const me = useActiveAccountDisplay()?.pubkey ?? "";
  const { device } = useNoticePrefs(me);
  const { granted, refused, ask, label, whenOpen, hint } = useDeviceNotifications();
  return (
    <Card className="overflow-hidden" data-testid="card-notices-settings" id="notifications-section">
      <div className="flex items-start gap-3 border-b border-border px-5 py-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-100 bg-white shadow-sm ring-1 ring-slate-100 dark:border-slate-800/60 dark:bg-slate-900 dark:ring-slate-800/60">
          <Bell className="h-4 w-4 text-brand-deep" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Replies and mentions
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            The bell counts replies, comments, quotes, mentions and reposts from your network: people you follow and
            people who are verified.
          </p>
        </div>
      </div>
      <div className="p-5">
        <ToggleRow
          id="notices-device"
          label={label}
          hint={
            hint ??
            `When someone replies, comments, quotes or mentions you. ${whenOpen} There's no sound, and reposts aren't included.`
          }
          checked={device && granted}
          disabled={refused}
          onChange={(on) =>
            void (async () => {
              setNoticePrefs(me, { device: on && (await ask()) });
            })()
          }
        />
      </div>
    </Card>
  );
}
