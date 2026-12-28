/** What the notification switches in Settings share: a row with a switch, and the device's permission. */
import { useState } from "react";
import { Switch } from "@/components/ui/switch";
import { isInstalledApp, isInstalledPhoneApp } from "@/lib/installedApp";

export function ToggleRow({
  id,
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <label htmlFor={id} className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
      </label>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} data-testid={id} />
    </div>
  );
}

/**
 * Whether this device may show notifications, asked for only when a switch is turned on.
 *
 * Installed, there is no tab to keep open. On a phone the system also pauses the app soon after it
 * leaves the screen, so "while it's open" is the promise; a desktop's installed app runs on, and
 * its permission still lives in the browser's site settings.
 */
export function useDeviceNotifications() {
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission,
  );
  const [installed] = useState(isInstalledApp);
  const [onPhone] = useState(isInstalledPhoneApp);
  return {
    granted: permission === "granted",
    /** It can't be turned on from here. */
    refused: permission === "denied" || permission === "unsupported",
    /** Asks, where it hasn't been; whether they may be shown. */
    ask: async (): Promise<boolean> => {
      if (permission === "unsupported") return false;
      const result = permission === "granted" ? "granted" : await Notification.requestPermission();
      setPermission(result);
      return result === "granted";
    },
    label: installed ? "Notifications" : "Browser notifications",
    whenOpen: onPhone
      ? "You get these while the app is open. Your phone pauses it soon after you switch away."
      : installed
        ? "You get these while the app is open."
        : "You get these while Brainstorm is open in a tab.",
    hint:
      permission === "denied"
        ? onPhone
          ? "Blocked in your phone's notification settings for this app."
          : "Blocked in your browser's site settings."
        : permission === "unsupported"
          ? "This browser doesn't offer them."
          : undefined,
  };
}
