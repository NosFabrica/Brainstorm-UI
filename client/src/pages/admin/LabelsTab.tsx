import { LabelsCard } from "@/components/admin/labels/LabelsCard";

/** The Labels tab: scams, spam and impostors the labelling service found. */
export function LabelsTab() {
  return (
    <div
      className="overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-sm dark:shadow-none"
      data-testid="panel-labels"
    >
      <LabelsCard />
    </div>
  );
}
