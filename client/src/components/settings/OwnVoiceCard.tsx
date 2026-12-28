/** Settings › Assistants: whether the Assistant reads the person's own posts and articles to draft as they write (lib/ownVoice). */
import { PenLine } from "lucide-react";
import { ToggleRow } from "@/components/settings/deviceNotifications";
import { Card } from "@/components/ui/card";
import { setOwnVoice, useOwnVoiceOn } from "@/lib/ownVoice";

export function OwnVoiceCard() {
  const on = useOwnVoiceOn();
  return (
    <Card className="overflow-hidden" data-testid="card-own-voice">
      <div className="flex items-start gap-3 border-b border-border px-5 py-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-100 bg-white shadow-sm ring-1 ring-slate-100 dark:border-slate-800/60 dark:bg-slate-900 dark:ring-slate-800/60">
          <PenLine className="h-4 w-4 text-brand-deep" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Your voice and style
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            For the posts, replies, articles and events the Assistant drafts for you.
          </p>
        </div>
      </div>
      <div className="p-5">
        <ToggleRow
          id="own-voice"
          label="Write the way I write"
          hint="The Assistant reads some of your recent public posts and articles to match how you write. They are sent to the AI model you use, along with what you ask. Your choice is kept on this device."
          checked={on}
          onChange={setOwnVoice}
        />
      </div>
    </Card>
  );
}
