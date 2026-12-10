import { MASTHEAD } from "@/lib/frontPage/edition";
import playfair900 from "@/lib/frontPage/skin/fonts/playfair-display-latin-900-normal.woff2?url";
import sourceSerif400 from "@/lib/frontPage/skin/fonts/source-serif-4-latin-400-normal.woff2?url";
import { cn } from "@/lib/utils";

// The paper's own faces (lib/frontPage/skin/fonts.ts carries them inside the paper's frame):
// here by address, fetched only when a nameplate is on screen, under names of their own so
// nothing else in the app picks them up.
const FACES = `
@font-face{font-family:"Nameplate Display";font-weight:900;font-display:swap;src:url(${playfair900}) format("woff2")}
@font-face{font-family:"Nameplate Text";font-weight:400;font-display:swap;src:url(${sourceSerif400}) format("woff2")}`;
const DISPLAY = '"Nameplate Display", Georgia, "Times New Roman", serif';
const TEXT = '"Nameplate Text", Georgia, "Times New Roman", serif';

/**
 * The top of the reader's paper as it will print, small: the rule, the name in the paper's
 * heavy serif and the line under it. Shown above the fields that set them (Make it yours,
 * the first-run questions), so a name is chosen by how it reads on a nameplate.
 *
 * `name` blank: the standing name. `motto` blank: the paper writes its own line, and the
 * plate says so in place of one.
 */
export function Nameplate({ name, motto, className }: { name: string; motto: string; className?: string }) {
  const title = name.trim() || MASTHEAD;
  const line = motto.trim();
  return (
    <div
      className={cn("overflow-hidden rounded-lg border border-border bg-muted/40 px-4 pb-3 pt-0", className)}
      data-testid="front-page-nameplate"
      aria-label="How the top of your paper will read"
    >
      <style>{FACES}</style>
      <div className="h-0.5 bg-gradient-to-r from-brand-primary to-brand-accent" aria-hidden="true" />
      <p
        className="mt-3 break-words text-[1.7rem] font-black leading-[1.1] tracking-tight text-foreground"
        style={{ fontFamily: DISPLAY }}
      >
        {title}
      </p>
      <p
        className={cn("mt-1.5 break-words text-sm", line ? "text-foreground/80" : "italic text-muted-foreground")}
        style={{ fontFamily: TEXT }}
      >
        {line || "Your paper writes its own line"}
      </p>
      <div className="mt-3 border-t-2 border-foreground/80" aria-hidden="true" />
    </div>
  );
}
