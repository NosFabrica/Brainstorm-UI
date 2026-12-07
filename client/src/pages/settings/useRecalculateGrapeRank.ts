import { useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { queryClient } from "@/lib/queryClient";
import { grapeRankQueued } from "@/services/queries/graperank";
import { startScoringOrThrow } from "@/services/trustAnchor";
import { scoringErrorToast } from "@/lib/scoringStart";

/**
 * Settings' "Recalculate GrapeRank" (and the preset toast's "Recalculate now"):
 * starts a run, takes the answer as the new run status, and goes to the
 * dashboard, where the run is followed.
 */
export function useRecalculateGrapeRank() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const user = useActiveAccountDisplay();
  return useMutation({
    mutationFn: startScoringOrThrow,
    onSuccess: (data) => {
      grapeRankQueued(queryClient, user?.pubkey, data);
      toast({
        title: "Recalculation started",
        description: "Recalculating now — redirecting to your dashboard.",
        duration: 4000,
      });
      setTimeout(() => navigate("/dashboard"), 600);
    },
    onError: (error) => toast({ ...scoringErrorToast(error, "Recalculation failed"), duration: 5000 }),
  });
}

export type RecalculateGrapeRank = ReturnType<typeof useRecalculateGrapeRank>;
