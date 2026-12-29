/** Other words for a post being written, from Brainstorm: under the writer's own, which stay until they use one. */
import { BrainLogo } from "@/components/BrainLogo";
import { Button } from "@/components/ui/button";
import type { PostOffer } from "@/lib/postOffers";

export function PostOffers({
  offer,
  onUse,
  onKeep,
}: {
  offer: PostOffer;
  onUse: (way: number) => void;
  onKeep: () => void;
}) {
  const { ways, post } = offer;
  const title =
    post === undefined && ways[0].length > 1
      ? `As a thread of ${ways[0].length}`
      : ways.length > 1
        ? `${ways.length} other ways to say it`
        : "Another way to say it";
  return (
    <div
      role="group"
      aria-label={`${title}, from Brainstorm`}
      className="mb-1 mt-2 rounded-xl p-2"
      style={{ background: "rgb(16 185 129 / 0.12)" }}
      data-offered
      data-testid="post-offer"
    >
      <p className="flex items-center gap-1.5 px-2 pb-1 pt-0.5 text-sm font-medium text-slate-700 dark:text-slate-200">
        <span aria-hidden className="flex">
          <BrainLogo size={14} />
        </span>
        {title}
      </p>
      {ways.map((texts, i) => (
        <button
          key={i}
          type="button"
          onClick={() => onUse(i)}
          className="block w-full rounded-lg px-2 py-2 text-left hover:bg-white/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50 dark:hover:bg-white/10"
        >
          {texts.map((text, n) => (
            <span
              key={n}
              className="mb-2 block whitespace-pre-line break-words text-base leading-snug text-slate-900 dark:text-slate-100"
            >
              {texts.length > 1 && (
                <span className="mr-1.5 text-sm tabular-nums text-slate-500 dark:text-slate-400">{n + 1}.</span>
              )}
              {text}
            </span>
          ))}
          <span className="block text-sm font-semibold text-emerald-700 dark:text-emerald-400">Use this</span>
        </button>
      ))}
      <Button variant="ghost" size="sm" className="px-2" onClick={onKeep}>
        Keep mine
      </Button>
    </div>
  );
}
