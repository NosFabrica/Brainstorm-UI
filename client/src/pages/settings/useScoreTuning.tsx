/**
 * Score tuning in Settings: what the Account may tune, and the two writes.
 * Saving weights selects Custom; like a preset switch, both writes offer, never
 * demand, a recalculation, since published numbers follow at the next run.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import { invalidatePresetDrivenReads } from "@/hooks/useTrustPresetSync";
import { apiClient } from "@/services/api";
import { WeightErrors } from "@/services/api/graperank";
import type { TrustPresetChoice } from "./useTrustPresetChoice";

export function scoreTuningQueryKey(pubkey?: string | null) {
  return ["/user/graperank/presets", pubkey ?? null] as const;
}

export function useScoreTuning(
  pubkey: string | undefined,
  enabled: boolean,
  presetChoice: TrustPresetChoice,
  onRecalculate: () => void,
) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const key = scoreTuningQueryKey(pubkey);
  const query = useQuery({
    queryKey: key,
    queryFn: () => apiClient.getScoreTuning(),
    enabled: enabled && !!pubkey,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const [weightErrors, setWeightErrors] = useState<Record<string, string>>({});

  function offerRecalculation(title: string, description: string) {
    toast({
      title,
      description,
      duration: 8000,
      action: (
        <ToastAction altText="Recalculate now" onClick={() => onRecalculate()} data-testid="toast-recalc-now">
          Recalculate now
        </ToastAction>
      ),
    });
  }

  function failed(title: string, error: unknown) {
    toast({
      variant: "destructive",
      title,
      description: error instanceof Error ? error.message : "Please try again.",
      duration: 5000,
    });
  }

  const saveWeights = useMutation({
    mutationFn: (weights: Record<string, number>) => apiClient.saveCustomWeights(weights),
    onMutate: () => setWeightErrors({}),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: key });
      if (presetChoice.activePreset !== "custom") {
        // Selecting Custom reloads the preset-driven reads and offers the recalculation.
        presetChoice.handlePresetChange("custom");
        return;
      }
      invalidatePresetDrivenReads(queryClient);
      offerRecalculation(
        "Custom weights saved",
        "Your pages use them now. Published numbers change after your next calculation.",
      );
    },
    onError: (error) => {
      if (error instanceof WeightErrors) setWeightErrors(error.fields);
      else failed("Couldn't save your weights", error);
    },
  });

  const pickAlgorithm = useMutation({
    mutationFn: (algorithm: string) => apiClient.setScoreAlgorithm(algorithm),
    onSuccess: async (_data, algorithm) => {
      await queryClient.invalidateQueries({ queryKey: key });
      const label = query.data?.algorithms.find((a) => a.name === algorithm)?.label ?? algorithm;
      offerRecalculation("Algorithm changed", `Your next calculation uses ${label}.`);
    },
    onError: (error) => failed("Couldn't change your algorithm", error),
  });

  return { tuning: query.data ?? null, weightErrors, saveWeights, pickAlgorithm };
}

export type ScoreTuningControl = ReturnType<typeof useScoreTuning>;
