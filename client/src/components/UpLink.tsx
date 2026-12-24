import type { ComponentProps } from "react";
import { Link } from "wouter";
import { useGoUp } from "@/hooks/useGoBack";

/**
 * A page's own way up to a place it names: "Developers", "Your lists". A plain link there
 * would add that place on top of this page, and the browser's Back would return to the page
 * just left; this one goes the way `useGoUp` does. Still a link for a middle click or a copy.
 */
export function UpLink({
  href,
  onClick,
  ...props
}: Omit<ComponentProps<"a">, "href"> & {
  href: string;
}) {
  const goUp = useGoUp();
  return (
    <Link
      {...props}
      href={href}
      onClick={(e: React.MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        goUp(href);
      }}
    />
  );
}
