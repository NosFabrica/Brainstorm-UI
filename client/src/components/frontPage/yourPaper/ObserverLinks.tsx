import { useState } from "react";
import { Check, Copy, ExternalLink, Link2, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copyToClipboard } from "@/lib/clipboard";
import { observerNaddr, observerUrl } from "@/lib/frontPage/observerSite";

/**
 * Copy or share the reader's Observer site by its web address. `all` adds the ways fewer readers
 * want: opening it, and its naddr for Nostr apps.
 */
export function ObserverLinks({ pubkey, all = false }: { pubkey: string; all?: boolean }) {
  const [copied, setCopied] = useState<"link" | "naddr" | null>(null);
  const url = observerUrl(pubkey);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const copy = (what: "link" | "naddr", text: string) => {
    void copyToClipboard(text).then((copiedNow) => {
      if (!copiedNow) return;
      setCopied(what);
      setTimeout(() => setCopied((held) => (held === what ? null : held)), 1500);
    });
  };
  const link = "flex-1 justify-center";
  return (
    <div className="flex flex-wrap gap-x-2 gap-y-1" data-testid="front-page-observer-links">
      <Button
        size="sm"
        variant="ghost"
        className={link}
        onClick={() => copy("link", url)}
        data-testid="front-page-observer-copy-link"
      >
        {copied === "link" ? <Check className="mr-2 h-4 w-4" /> : <Link2 className="mr-2 h-4 w-4" />}
        {copied === "link" ? "Link copied" : "Copy link"}
      </Button>
      {canShare && (
        <Button
          size="sm"
          variant="ghost"
          className={link}
          onClick={() => void navigator.share({ title: "My Observer", url }).catch(() => undefined)}
          data-testid="front-page-observer-share"
        >
          <Share2 className="mr-2 h-4 w-4" /> Share
        </Button>
      )}
      {all && (
        <>
          <Button asChild size="sm" variant="ghost" className={link}>
            <a href={url} target="_blank" rel="noopener noreferrer" data-testid="front-page-observer-open">
              <ExternalLink className="mr-2 h-4 w-4" /> Open my Observer
            </a>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className={link}
            onClick={() => copy("naddr", observerNaddr(pubkey))}
            data-testid="front-page-observer-copy"
          >
            {copied === "naddr" ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
            {copied === "naddr" ? "Copied" : "Copy naddr"}
          </Button>
        </>
      )}
    </div>
  );
}
