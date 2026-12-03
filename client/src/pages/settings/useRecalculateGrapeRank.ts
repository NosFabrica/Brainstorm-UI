import { useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { queryClient } from "@/lib/queryClient";
import { GRAPERANK_RESULT_KEY, noteGrapeRankTriggered } from "@/services/queries/graperank";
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
  return useMutation({
    mutationFn: startScoringOrThrow,
    onSuccess: (data) => {
      noteGrapeRankTriggered();
      if (data?.data && typeof data.data === "object") {
        queryClient.setQueryData(GRAPERANK_RESULT_KEY, data);
      }
      void queryClient.invalidateQueries({ queryKey: GRAPERANK_RESULT_KEY });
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
