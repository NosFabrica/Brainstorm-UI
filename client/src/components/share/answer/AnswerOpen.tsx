/**
 * The box as it opens under a post (AnswerBox): in place, or, on a phone, up from the bottom. A
 * file of its own because it is fetched only when it is wanted (Answer).
 */
import type { ComponentProps } from "react";
import { AnswerBox } from "@/components/share/answer/AnswerBox";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { answeringWhat } from "@/lib/answerWays";

export default function AnswerOpen(props: ComponentProps<typeof AnswerBox>) {
  if (!props.sheet) return <AnswerBox {...props} />;
  return (
    <Drawer open onOpenChange={(next) => !next && props.onClose()} shouldScaleBackground={false}>
      <DrawerContent
        aria-describedby={undefined}
        // Into the box, and only now: opened from the chat, the chat keeps the cursor until the sheet is up.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).querySelector("textarea")?.focus({ preventScroll: true });
        }}
        className="bg-card pb-[env(safe-area-inset-bottom)] outline-none"
      >
        <DrawerTitle className="sr-only">{answeringWhat(props.as, props.on)}</DrawerTitle>
        <div className="max-h-[80dvh] overflow-y-auto p-4">
          <AnswerBox {...props} />
        </div>
      </DrawerContent>
    </Drawer>
  );
}
