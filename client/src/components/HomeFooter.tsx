import { useLocation } from "wouter";
import { cn } from "@/lib/utils";

const LINKS = [
  { label: "About", path: "/about" },
  { label: "How search works", path: "/how-search-works" },
  { label: "Developers", path: "/developers" },
  { label: "Q&A", path: "/faq" },
  { label: "Privacy", path: "/privacy", onPhones: true },
  { label: "Terms", path: "/terms", onPhones: true },
];

/** The home page's quiet bottom row. */
export function HomeFooter() {
  const [, setLocation] = useLocation();
  return (
    // A narrow phone has room for one short line, so it gets the two legal links
    // alone. A landscape phone has no height for even that (these links were what
    // the Recent panel collided with), so there they stay one rotation away.
    // A layer below the search box (main, z-10), whose suggestions open over it.
    <footer
      className="relative z-0 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 px-4 py-4 text-xs sm:justify-start sm:px-8 short:!hidden"
      data-testid="footer-home"
    >
      {LINKS.map((l) => (
        <button
          key={l.path}
          type="button"
          onClick={() => setLocation(l.path)}
          className={cn(
            "rounded font-medium text-slate-500 transition-colors hover:text-brand-deep focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40 dark:text-slate-400 dark:hover:text-white",
            !l.onPhones && "hidden sm:block",
          )}
          data-testid={`footer-home-${l.path.slice(1)}`}
        >
          {l.label}
        </button>
      ))}
    </footer>
  );
}
