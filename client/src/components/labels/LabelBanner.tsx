import { useState } from "react";
import { Link } from "wouter";
import { nip19 } from "nostr-tools";
import { ArrowRight, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAccountLabel } from "@/hooks/useAccountLabel";
import { apiClient } from "@/services/api";
import { cn } from "@/lib/utils";

const WORDS = {
  scam: {
    title: "This account is running a scam",
    body: "Don't send it money, don't open its links, and don't share keys or codes with it.",
  },
  impersonation: {
    title: "This account pretends to be someone else",
    body: "It uses another person's name or picture. Don't send it money or trust its messages.",
  },
};

const MAX_APPEAL = 1000;

/** The owner's way to say it is wrong. The label stands until a person has looked. */
function Appeal() {
  const [state, setState] = useState<"closed" | "open" | "sending" | "sent">("closed");
  const [text, setText] = useState("");
  const [failed, setFailed] = useState(false);
  if (state === "sent")
    return (
      <p className="mt-3 text-sm text-red-900 dark:text-red-100" role="status" data-testid="appeal-sent">
        Sent. A person will look at it. The warning stays until then.
      </p>
    );
  if (state === "closed")
    return (
      <Button
        variant="outline"
        size="sm"
        className="mt-3"
        onClick={() => setState("open")}
        data-testid="button-appeal-open"
      >
        This is wrong
      </Button>
    );
  async function send() {
    setState("sending");
    setFailed(false);
    try {
      await apiClient.appealLabel(text.trim());
      setState("sent");
    } catch {
      setFailed(true);
      setState("open");
    }
  }
  return (
    <form
      className="mt-3 max-w-prose space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <label htmlFor="appeal-text" className="text-sm font-medium text-red-900 dark:text-red-100">
        Tell us why this is wrong
      </label>
      <Textarea
        id="appeal-text"
        value={text}
        maxLength={MAX_APPEAL}
        onChange={(e) => setText(e.target.value)}
        data-testid="input-appeal"
      />
      {failed && (
        <p className="text-sm text-red-700 dark:text-red-300" role="alert">
          That didn't go through. Try again.
        </p>
      )}
      <Button type="submit" size="sm" disabled={!text.trim() || state === "sending"} data-testid="button-appeal-send">
        {state === "sending" ? "Sending…" : "Ask for a review"}
      </Button>
    </form>
  );
}

/** What a scam's or an impostor's own page leads with. Nothing for a bot: its mark says enough. */
export function LabelBanner({ pubkey, own, className }: { pubkey: string; own: boolean; className?: string }) {
  const found = useAccountLabel(pubkey);
  if (!found?.label) return null;
  const words = WORDS[found.label];
  return (
    <section
      role="alert"
      aria-labelledby="label-title"
      className={cn(
        "rounded-2xl border border-red-300 bg-red-50 p-4 shadow-sm dark:border-red-500/40 dark:bg-red-950/40 sm:p-5",
        className,
      )}
      data-testid="label-banner"
    >
      <div className="flex items-start gap-3.5">
        <TriangleAlert className="mt-0.5 h-6 w-6 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2
            id="label-title"
            className="text-base font-bold leading-snug text-red-900 dark:text-red-100 sm:text-lg"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {words.title}
          </h2>
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-red-900/85 dark:text-red-100/85">{words.body}</p>
          {found.copies && (
            <Link
              href={`/p/${nip19.npubEncode(found.copies)}`}
              className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-red-800 underline underline-offset-2 dark:text-red-100"
              data-testid="label-real-account"
            >
              Go to the real account <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
          {own && <Appeal />}
        </div>
      </div>
    </section>
  );
}
