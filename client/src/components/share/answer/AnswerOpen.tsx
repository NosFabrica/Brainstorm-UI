/**
 * The box as it opens under a post (AnswerBox): in place, or, on a phone, up from the bottom. A
 * file of its own because it is fetched only when it is wanted (Answer).
 */
import type { ComponentProps } from "react";
import { AnswerBox } from "@/components/share/answer/AnswerBox";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { RepostBox } from "@/components/share/answer/RepostBox";
import { answeringWhat, type UnderAs } from "@/lib/answerWays";

type Opened = Omit<ComponentProps<typeof AnswerBox>, "as"> & { as: UnderAs };

const Box = ({ as, ...rest }: Opened) => (as === "repost" ? <RepostBox {...rest} /> : <AnswerBox as={as} {...rest} />);

export default function AnswerOpen(props: Opened) {
  if (!props.sheet) return <Box {...props} />;
  return (
    <Drawer open onOpenChange={(next) => !next && props.onClose()} shouldScaleBackground={false}>
      <DrawerContent
        aria-describedby={undefined}
        // Into the box, and only now: opened from the chat, the chat keeps the cursor until the sheet is up.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement)
            .querySelector<HTMLElement>("textarea, [data-testid=repost-yes]")
            ?.focus({ preventScroll: true });
        }}
        className="bg-card pb-[env(safe-area-inset-bottom)] outline-none"
      >
        <DrawerTitle className="sr-only">{answeringWhat(props.as, props.on)}</DrawerTitle>
        <div className="max-h-[80dvh] overflow-y-auto p-4">
          <Box {...props} />
        </div>
      </DrawerContent>
    </Drawer>
  );
}
