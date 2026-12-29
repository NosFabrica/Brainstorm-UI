import { Bot, TriangleAlert, VenetianMask } from "lucide-react";
import { Chip } from "@/components/ui/chip";
import { useAccountLabel } from "@/hooks/useAccountLabel";
import { cn } from "@/lib/utils";

const MARK = {
  scam: { icon: TriangleAlert, text: "Scam", title: "Brainstorm found this account running a scam" },
  impersonation: { icon: VenetianMask, text: "Impostor", title: "This account pretends to be someone else" },
};

/**
 * Beside a person's name: this account is a scam or an impostor. "Bot" is neutral
 * and small, since being automated is no harm. Draws nothing for anyone else.
 * CompromisedMark, which every name row carries, puts it there.
 */
export function LabelMark({
  pubkey,
  size = "sm",
  className,
}: {
  pubkey: string | null | undefined;
  size?: "sm" | "md";
  className?: string;
}) {
  const found = useAccountLabel(pubkey);
  if (!found) return null;
  if (!found.label)
    return (
      <Chip
        tone="slate"
        size={size}
        icon={Bot}
        className={cn("shrink-0", className)}
        title="An automated account"
        data-testid="label-mark"
      >
        Bot
      </Chip>
    );
  const { icon, text, title } = MARK[found.label];
  return (
    <Chip
      tone="danger"
      size={size}
      icon={icon}
      className={cn("shrink-0 font-semibold", className)}
      title={title}
      data-testid="label-mark"
    >
      {text}
    </Chip>
  );
}
