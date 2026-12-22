import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { ArrowRight, ArrowUp, ChevronDown, FileText, HelpCircle, Link2, List, ShieldCheck } from "lucide-react";
import { m, AnimatePresence, Motion } from "@/lib/motion";
import { InfoPageLayout } from "@/components/InfoPageLayout";
import { PageHeader } from "@/components/PageHeader";
import { pageWidth } from "@/lib/pageWidth";
import { cn } from "@/lib/utils";

/**
 * The Privacy and Terms pages. The words are the approved copy and are never
 * changed here (LegalDocLayout.test holds them to it); this decides only how
 * they read. A page marks what a paragraph is, and the text stays whole:
 *
 *   as: "item"      one of a list; neighbours share the list
 *   as: "heading"   a line that titles what follows it
 *   lead: true      its first sentence is its own title, set in bold
 *
 * Headings written in capitals are shown in ordinary ones. Paragraphs written
 * in capitals keep them: in a contract that can be on purpose.
 */
export type Block =
  { type: "p"; text: string; as?: "item" | "heading"; lead?: true } | { type: "address"; lines: string[] };
type Paragraph = Extract<Block, { type: "p" }>;

export interface Section {
  id: string;
  title: string;
  blocks: Block[];
  ordered?: boolean;
}

type DocKind = "privacy" | "terms";

interface LegalDocLayoutProps {
  testId: string;
  docKind: DocKind;
  title: string;
  lastRevised: string;
  preamble: string[];
  sections: Section[];
  contactEmail: string;
  contactSubject: string;
}

const NAMES = ["Brainstorm", "California", "Do-Not-Track", "Nostr"];
const inCapitals = (text: string) => text === text.toUpperCase();

/** "7. PUBLICLY AVAILABLE NOSTR DATA" → "7. Publicly available Nostr data". */
function sentenceCase(title: string): string {
  if (!inCapitals(title)) return title;
  const lower = title.toLowerCase().replace(/[a-z]/, (first) => first.toUpperCase());
  return NAMES.reduce((text, name) => text.replace(new RegExp(`\\b${name}\\b`, "gi"), name), lower);
}

/** "BRAINSTORM TERMS OF USE" → "Brainstorm Terms of Use". */
function titleCase(title: string): string {
  if (!inCapitals(title)) return title;
  return title.toLowerCase().replace(/\b(?!of\b)[a-z]/g, (first) => first.toUpperCase());
}

function splitTitle(title: string): { num: string | null; rest: string } {
  const [, num, rest] = title.match(/^(\d+\.)\s*([\s\S]*)$/) ?? [];
  return num ? { num, rest } : { num: null, rest: title };
}

/** Neighbouring items as one list; everything else on its own. */
function grouped(blocks: Block[]): (Exclude<Block, { as: "item" }> | Paragraph[])[] {
  const groups: (Block | Paragraph[])[] = [];
  for (const block of blocks) {
    const last = groups[groups.length - 1];
    if (block.type !== "p" || block.as !== "item") groups.push(block);
    else if (Array.isArray(last)) last.push(block);
    else groups.push([block]);
  }
  return groups;
}

const BODY = "text-base leading-[1.7] text-slate-700 dark:text-slate-300";

export function LegalDocLayout({
  testId,
  docKind,
  title,
  lastRevised,
  preamble,
  sections,
  contactEmail,
  contactSubject,
}: LegalDocLayoutProps) {
  const [activeId, setActiveId] = useState<string>(sections[0]?.id ?? "");
  const [showTop, setShowTop] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const contactHref = `mailto:${contactEmail}?subject=${encodeURIComponent(contactSubject)}`;

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveId(visible[0].target.id);
      },
      { rootMargin: "-120px 0px -65% 0px", threshold: 0 },
    );
    sections.forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [sections]);

  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 600);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const el = document.getElementById(window.location.hash.replace("#", ""));
    if (el) requestAnimationFrame(() => el.scrollIntoView({ behavior: "auto", block: "start" }));
  }, []);

  // The phone's menu lies over the text, so a tap on the text, or Escape, puts it away.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const goToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      window.history.replaceState(null, "", `#${id}`);
      setActiveId(id);
    }
    setMenuOpen(false);
  };

  /** Opening it brings the bar up under the header, so the whole list fits above the tab bar on a short phone. */
  const toggleMenu = () => {
    if (!menuOpen) menuRef.current?.scrollIntoView({ behavior: "auto", block: "start" });
    setMenuOpen(!menuOpen);
  };

  /** The text as written, with the contact address as a link. */
  const withContact = (text: string): ReactNode =>
    text.split(contactEmail).flatMap((part, i) =>
      i === 0
        ? [part]
        : [
            <a
              key={i}
              href={contactHref}
              className="font-medium text-brand-link underline decoration-brand-link/40 underline-offset-2 hover:decoration-brand-link"
              data-testid={`link-contact-email-${docKind}`}
            >
              {contactEmail}
            </a>,
            part,
          ],
    );

  const paragraph = ({ text, lead }: Paragraph): ReactNode => {
    const end = lead ? text.indexOf(". ") + 1 : 0;
    if (!end) return withContact(text);
    return (
      <>
        <strong className="font-semibold text-slate-900 dark:text-slate-100">{text.slice(0, end)}</strong>
        {withContact(text.slice(end))}
      </>
    );
  };

  const address = (lines: string[], key?: number) => (
    <address
      key={key}
      className={cn("border-l-2 border-brand-primary/40 pl-4 not-italic", BODY)}
      data-testid="text-contact-address"
    >
      {lines.map((line) => (
        <span key={line} className="block">
          {line}
        </span>
      ))}
    </address>
  );

  const contents = (
    <nav aria-label="Table of contents">
      <ul>
        {sections.map((section) => {
          const { num, rest } = splitTitle(sentenceCase(section.title));
          const isActive = activeId === section.id;
          return (
            <li key={section.id}>
              <button
                type="button"
                onClick={() => goToSection(section.id)}
                aria-current={isActive ? "location" : undefined}
                className={cn(
                  "flex w-full gap-2.5 border-l-2 py-2.5 pl-4 pr-2 text-left text-sm leading-snug transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-primary lg:py-1.5 lg:text-[13px]",
                  isActive
                    ? "border-brand-primary font-semibold text-slate-900 dark:border-brand-link dark:text-slate-100"
                    : "border-slate-200 text-slate-500 hover:border-slate-400 hover:text-slate-900 dark:border-slate-800 dark:text-slate-400 dark:hover:border-slate-600 dark:hover:text-slate-100",
                )}
                data-testid={`toc-link-${docKind}-${section.id}`}
              >
                {num && <span className="w-5 shrink-0 tabular-nums">{num.replace(".", "")}</span>}
                <span>{rest}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );

  const h1 = titleCase(title);
  const brand = h1.slice(0, h1.indexOf(" "));
  const active = sections.find((s) => s.id === activeId);
  const other =
    docKind === "privacy"
      ? { href: "/terms", label: "Terms of Use", icon: FileText, testId: "link-related-terms" }
      : { href: "/privacy", label: "Privacy Notice", icon: ShieldCheck, testId: "link-related-privacy" };
  const related = [
    { ...other, kicker: "Read next" },
    {
      href: "/faq",
      label: "Visit the FAQ",
      kicker: "Questions?",
      icon: HelpCircle,
      testId: `link-related-faq-${docKind}`,
    },
  ];

  return (
    <InfoPageLayout testId={testId}>
      <div className={cn(pageWidth("standard"), "py-8 sm:py-12")} data-testid="legal-document">
        <PageHeader
          kicker="Legal"
          title={
            <>
              {brand} <span className="text-brand-link">{h1.slice(brand.length + 1)}</span>
            </>
          }
          subtitle={<span data-testid={`text-${docKind}-revised`}>{lastRevised}</span>}
          testId={`header-${docKind}`}
        />

        <div className="mt-8 lg:mt-12 lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-16">
          <aside className="hidden lg:block">
            <div className="sticky top-24 max-h-[calc(100vh-8rem)] overflow-y-auto pb-4">
              <p className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">On this page</p>
              {contents}
            </div>
          </aside>

          {/* On a phone the menu stays in reach under the header, and says which section this is. */}
          <div ref={menuRef} className="sticky top-14 z-30 -mx-4 scroll-mt-14 sm:-mx-6 lg:hidden">
            <button
              type="button"
              onClick={toggleMenu}
              aria-expanded={menuOpen}
              aria-controls={`toc-panel-${docKind}`}
              aria-label={`Sections. Now: ${active ? sentenceCase(active.title) : ""}`}
              className="flex min-h-12 w-full items-center justify-between gap-3 border-y border-slate-200 bg-white/95 px-4 text-left backdrop-blur dark:border-slate-800 dark:bg-slate-950/95 sm:px-6"
              data-testid={`button-toc-toggle-${docKind}`}
            >
              <List aria-hidden className="h-4 w-4 shrink-0 text-brand-primary dark:text-brand-link" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {active && sentenceCase(active.title)}
              </span>
              <ChevronDown
                aria-hidden
                className={cn("h-5 w-5 shrink-0 text-slate-500 transition-transform", menuOpen && "rotate-180")}
              />
            </button>
            {menuOpen && (
              <div
                id={`toc-panel-${docKind}`}
                className="absolute inset-x-0 top-full max-h-[60dvh] overflow-y-auto overscroll-contain border-b border-slate-200 bg-white px-4 py-3 shadow-lg dark:border-slate-800 dark:bg-slate-950 sm:px-6"
                data-testid={`toc-panel-${docKind}`}
              >
                {contents}
              </div>
            )}
          </div>

          <article className="mt-8 min-w-0 max-w-2xl lg:mt-0">
            <div className="space-y-5">
              {preamble.map((text) => (
                <p key={text} className={BODY}>
                  {withContact(text)}
                </p>
              ))}
            </div>

            {sections.map((section) => {
              const { num, rest } = splitTitle(sentenceCase(section.title));
              return (
                <section
                  key={section.id}
                  id={section.id}
                  className="mt-12 scroll-mt-32 border-t border-slate-200 pt-10 dark:border-slate-800 lg:scroll-mt-16"
                  data-testid={`section-${docKind}-${section.id}`}
                >
                  <div className="group flex items-start justify-between gap-3">
                    <h2 className="font-brand text-xl font-bold leading-snug tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
                      {num && <span className="text-brand-link">{num}</span>}
                      {num && " "}
                      {rest}
                    </h2>
                    <button
                      type="button"
                      onClick={() => goToSection(section.id)}
                      className="mt-1 hidden shrink-0 rounded-md p-1 text-slate-400 opacity-0 transition-opacity hover:text-brand-link focus-visible:opacity-100 group-hover:opacity-100 sm:block"
                      aria-label={`Link to section ${rest}`}
                      data-testid={`anchor-${docKind}-${section.id}`}
                    >
                      <Link2 className="h-4 w-4" />
                    </button>
                  </div>

                  {section.ordered ? (
                    <ol className="mt-5 list-outside list-decimal space-y-5 pl-7 marker:font-semibold marker:text-slate-400 dark:marker:text-slate-500">
                      {section.blocks.map((block, i) => (
                        <li key={i} className={cn("pl-1.5", BODY)}>
                          {block.type === "address" ? address(block.lines) : paragraph(block)}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <div className="mt-5 space-y-5">
                      {grouped(section.blocks).map((block, i) => {
                        if (Array.isArray(block)) {
                          // "(a) …" brings its own marker; anything else gets a bullet.
                          const lettered = /^\([a-z]\)/.test(block[0].text);
                          return (
                            <ul
                              key={i}
                              className={cn(
                                "space-y-3",
                                lettered
                                  ? "pl-7 [&>li]:-indent-7"
                                  : "list-outside list-disc pl-5 marker:text-brand-primary dark:marker:text-brand-link",
                              )}
                            >
                              {block.map((item) => (
                                <li key={item.text} className={cn(!lettered && "pl-1.5", BODY)}>
                                  {paragraph(item)}
                                </li>
                              ))}
                            </ul>
                          );
                        }
                        if (block.type === "address") return address(block.lines, i);
                        if (block.as === "heading")
                          return (
                            <h3
                              key={i}
                              className="!mt-8 text-base font-semibold text-slate-900 dark:text-slate-100 sm:text-lg"
                            >
                              {block.text}
                            </h3>
                          );
                        return (
                          <p key={i} className={BODY}>
                            {paragraph(block)}
                          </p>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}

            <div className="mt-14 grid gap-3 sm:grid-cols-2">
              {related.map(({ href, label, kicker, icon: Icon, testId: id }) => (
                <Link
                  key={href}
                  href={href}
                  className="group flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-[border-color,box-shadow] hover:border-brand-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary dark:border-slate-800 dark:bg-slate-950"
                  data-testid={id}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-primary/10 text-brand-primary dark:text-brand-link">
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-slate-500 dark:text-slate-400">{kicker}</span>
                    <span className="block text-[15px] font-semibold text-slate-900 dark:text-slate-100">{label}</span>
                  </span>
                  <ArrowRight
                    aria-hidden
                    className="h-4 w-4 shrink-0 text-slate-300 transition-[color,transform] group-hover:translate-x-0.5 group-hover:text-brand-primary dark:text-slate-600 dark:group-hover:text-brand-link"
                  />
                </Link>
              ))}
            </div>
          </article>
        </div>
      </div>

      {/* Back to top */}
      <Motion>
        <AnimatePresence>
          {showTop && (
            <m.button
              initial={{ opacity: 0, scale: 0.8, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.8, y: 10 }}
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              className="fixed bottom-[calc(1.5rem+var(--bs-bottom-chrome,0px)+var(--bs-corner-chrome,0px))] right-6 z-40 flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-lg transition-colors hover:text-brand-primary dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              aria-label="Back to top"
              data-testid={`button-back-to-top-${docKind}`}
            >
              <ArrowUp className="h-5 w-5" />
            </m.button>
          )}
        </AnimatePresence>
      </Motion>
    </InfoPageLayout>
  );
}
