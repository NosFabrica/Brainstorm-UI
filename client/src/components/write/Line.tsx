/** A line that grows with what is typed in it, as a title does. Enter goes on to what is under it. */
import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";

export function Line({
  label,
  value,
  onChange,
  onNext,
  className,
  autoFocus,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onNext: () => void;
  className: string;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const fit = useCallback(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, []);
  useLayoutEffect(fit, [fit, value]);
  useEffect(() => {
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [fit]);
  return (
    <textarea
      ref={field}
      rows={1}
      autoFocus={autoFocus}
      disabled={disabled}
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\n+/g, " "))}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        onNext();
      }}
      className={cn(
        "block w-full resize-none overflow-hidden bg-transparent outline-none placeholder:text-slate-400 disabled:opacity-60 dark:placeholder:text-slate-500",
        className,
      )}
    />
  );
}
