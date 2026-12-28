import { useEffect } from "react";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useHasSession } from "@/hooks/useHasSession";
import { toast } from "@/hooks/use-toast";
import { scoringNotice } from "@/lib/scoringStart";
import { resumeScoring } from "@/services/scoringDue";

/**
 * Starts the scores a closed tab left unstarted after onboarding (services/scoringDue).
 * Says so only when a run is on its way. Renders nothing; mount once at the app root.
 */
export function AutoResumeScoring() {
  const user = useActiveAccountDisplay();
  const pubkey = useHasSession() ? user?.pubkey : undefined;

  useEffect(() => {
    if (!pubkey) return;
    void resumeScoring(pubkey).then((start) => {
      if (start?.status === "queued") toast(scoringNotice(start));
    });
  }, [pubkey]);

  return null;
}
