import { useEffect, useId, useState } from "react";
import * as RadioGroupPrimitive from "@radix-ui/react-radio-group";
import { Check, Eye, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { RadioGroup } from "@/components/ui/radio-group";
import { ToggleChip } from "@/components/ui/toggle-chip";
import { MASTHEAD } from "@/lib/frontPage/edition";
import { LOOKS, type LookId, type PersonalSection } from "@/lib/frontPage/readerSettings";

const ABOUT: Record<LookId, { name: string; line: string }> = {
  brainstorm: { name: "Brainstorm", line: "Brainstorm's own. Clean and modern." },
  newsprint: { name: "Newsprint", line: "The classic front page." },
  airmail: { name: "Airmail", line: "A letter from far away. Calm, for a slow read." },
  metro: { name: "Metro", line: "The day as a transit map. Sharp and modern." },
  "night-wire": { name: "Night Wire", line: "The news in a code editor. Dark and quick to scan." },
  velvet: { name: "Velvet", line: "Opening night at the theatre. Dark and elegant." },
  funnies: { name: "Funnies", line: "A hand-drawn Sunday comic. Cheerful, for all ages." },
};

/** A page made when asked for, null until it is; one that can't be made stays null. */
function usePage(make: () => Promise<string>, inputs: string): string | null {
  const [page, setPage] = useState<{ inputs: string; html: string } | null>(null);
  useEffect(() => {
    let current = true;
    make().then(
      (html) => current && setPage({ inputs, html }),
      () => {},
    );
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `inputs` names everything `make` reads
  }, [inputs]);
  return page?.inputs === inputs ? page.html : null;
}

// The small picture is a real page in the real stylesheet, at about a fifth of its size: as wide
// as its card, whatever that is.
const PICTURE_SCALE = 0.212;
const PICTURE_SIZE = `${100 / PICTURE_SCALE}%`;

/** A front page the size of a stamp, in one look. Decoration: the card around it says its name. */
function Picture({ look, name }: { look: LookId; name: string }) {
  const html = usePage(async () => (await import("@/lib/frontPage/looks")).lookSample(look, name), `${look} ${name}`);
  return (
    <span className="block h-[92px] overflow-hidden rounded-t-[7px] bg-muted" aria-hidden="true">
      {html && (
        <iframe
          title=""
          tabIndex={-1}
          sandbox=""
          srcDoc={html}
          className="pointer-events-none max-w-none origin-top-left border-0"
          style={{ width: PICTURE_SIZE, height: PICTURE_SIZE, transform: `scale(${PICTURE_SCALE})` }}
        />
      )}
    </span>
  );
}

interface PreviewPaper {
  html: string;
  /** The sections left out of the copy that is published. */
  keptPrivate: readonly PersonalSection[];
}

/** The reader's own paper as it would be published in `look`: the same steps a publish takes. */
function Preview({ look, paper }: { look: LookId; paper: PreviewPaper }) {
  const html = usePage(
    async () => {
      const [{ publishedCopy }, { wearLook }, { withPaperCsp }, faces] = await Promise.all([
        import("@/lib/frontPage/personal"),
        import("@/lib/frontPage/looks"),
        import("@/lib/frontPage/validate"),
        look === "brainstorm" ? import("@/services/paperFaces").then((m) => m.paperFacesSoon(paper.html)) : undefined,
      ]);
      const copy = publishedCopy(paper.html, paper.keptPrivate).html;
      return withPaperCsp(await wearLook(copy, look, { faces, framed: true }));
    },
    JSON.stringify([look, paper.keptPrivate, paper.html]),
  );
  return html ? (
    <iframe
      key={look}
      title={`Your paper in ${ABOUT[look].name}`}
      sandbox=""
      srcDoc={html}
      referrerPolicy="no-referrer"
      className="block h-full w-full border-0 bg-white"
    />
  ) : (
    <span className="grid h-full place-items-center">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading the preview" />
    </span>
  );
}

/**
 * The look of the reader's paper (lib/frontPage/looks): one of seven, each shown as
 * a small front page, and their own paper previewed in it. Part of the Make it yours draft;
 * nothing is saved from here.
 */
export function LookPicker({
  look,
  onChange,
  name,
  paper,
  disabled,
}: {
  look: LookId;
  onChange: (look: LookId) => void;
  /** The paper's name, on the small pages; blank for the standing one. */
  name: string;
  /** The paper to preview; none while the reader has no paper. */
  paper?: PreviewPaper | null;
  disabled: boolean;
}) {
  const [previewing, setPreviewing] = useState(false);
  const labelId = useId();
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <span id={labelId} className="text-xs font-medium text-muted-foreground">
          Look of your paper
        </span>
        {paper && (
          <Button
            size="sm"
            variant="ghost"
            className="-my-1 h-7 gap-1 px-2 text-xs"
            onClick={() => setPreviewing(true)}
            aria-label="Preview your paper"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Preview
          </Button>
        )}
      </div>
      <RadioGroup
        value={look}
        onValueChange={(picked) => onChange(picked as LookId)}
        disabled={disabled}
        aria-labelledby={labelId}
        className="grid-cols-2 gap-2"
      >
        {LOOKS.map((id) => (
          <RadioGroupPrimitive.Item
            key={id}
            value={id}
            aria-label={ABOUT[id].name}
            // The standing one across the row, the six others two by two.
            className="overflow-hidden rounded-lg border border-border bg-card text-left outline-none ring-offset-background transition-shadow first:col-span-2 hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 data-[state=checked]:border-brand-primary data-[state=checked]:ring-1 data-[state=checked]:ring-brand-primary"
          >
            <Picture look={id} name={name.trim() || MASTHEAD} />
            <span className="flex h-8 items-center justify-between gap-2 border-t border-border px-2.5 text-xs font-medium text-foreground">
              {ABOUT[id].name}
              <RadioGroupPrimitive.Indicator>
                <Check className="h-3.5 w-3.5 text-brand-primary dark:text-brand-link" aria-hidden="true" />
              </RadioGroupPrimitive.Indicator>
            </span>
          </RadioGroupPrimitive.Item>
        ))}
      </RadioGroup>
      <p className="text-sm text-foreground" aria-live="polite" data-testid="front-page-look-line">
        {ABOUT[look].line}
      </p>
      <p className="text-xs text-muted-foreground" data-testid="front-page-look-note">
        Your paper wears it in the app, and on your public page from the next one you print here. Papers your Assistant
        publishes are in Newsprint.
      </p>
      {paper && (
        <Dialog open={previewing} onOpenChange={setPreviewing}>
          <DialogContent className="flex h-[92dvh] w-[calc(100vw-1rem)] max-w-[1280px] flex-col gap-0 overflow-hidden rounded-lg p-0">
            <div className="space-y-2 border-b border-border px-4 py-3 pr-12">
              <DialogTitle className="text-base">Your paper in {ABOUT[look].name}</DialogTitle>
              <DialogDescription className="sr-only">As people would see it once published.</DialogDescription>
              <div className="flex flex-wrap gap-1.5">
                {LOOKS.map((id) => (
                  <ToggleChip key={id} variant="soft" pressed={id === look} onClick={() => onChange(id)}>
                    {ABOUT[id].name}
                  </ToggleChip>
                ))}
              </div>
            </div>
            <div className="min-h-0 flex-1">
              <Preview look={look} paper={paper} />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
