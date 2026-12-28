/** Create, in the header of every page, signed in: a new post, and from there anything else (/create). */
import { Plus } from "lucide-react";
import { Link, useLocation } from "wouter";
import { FEATURES } from "@/config/featureFlags";

export function CreateButton() {
  const [location] = useLocation();
  if (!FEATURES.articles || /^\/create(\/|$)/.test(location)) return null;
  return (
    <Link
      href="/create"
      aria-label="Create"
      title="Create"
      className="inline-flex h-9 w-9 shrink-0 items-center justify-center gap-1 rounded-full bg-brand-primary text-sm font-semibold text-white transition-colors hover:bg-brand-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50 focus-visible:ring-offset-2 lg:w-auto lg:pl-2.5 lg:pr-3.5"
      data-testid="nav-create"
    >
      <Plus className="h-5 w-5 lg:h-4 lg:w-4" aria-hidden />
      <span className="hidden lg:inline">Create</span>
    </Link>
  );
}
