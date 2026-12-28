/** The reader's own face, beside where they write. */
import { DefaultAvatarImg } from "@/components/share/DefaultAvatarImg";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

export function Face({ picture, className }: { picture?: string; className?: string }) {
  return (
    <Avatar className={cn("h-8 w-8 shrink-0 rounded-full ring-1 ring-slate-200 dark:ring-slate-800", className)}>
      {picture ? <AvatarImage src={picture} alt="" className="object-cover" /> : null}
      <AvatarFallback className="overflow-hidden rounded-full">
        <DefaultAvatarImg />
      </AvatarFallback>
    </Avatar>
  );
}
