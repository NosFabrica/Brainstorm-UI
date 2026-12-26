import { useState } from "react";
import { useUrlParam } from "@/hooks/useUrlParam";
import { AboutCard, ContactCard } from "@/components/settings/AboutCards";
import { useLocation } from "wouter";
import { HelpCircle, ChevronDown, ArrowRight } from "lucide-react";
import { m, AnimatePresence, Motion } from "@/lib/motion";
import { BrainLogo } from "@/components/BrainLogo";
import { InfoPageLayout } from "@/components/InfoPageLayout";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { pageWidth } from "@/lib/pageWidth";
import { cn } from "@/lib/utils";

const userFaqs = [
  {
    question: "Can I switch between Brainstorm's view and my own?",
    answer:
      "Yes. Signed out, every score is Brainstorm's view. Once you're signed in and your own scores have been calculated, you can switch to My perspective. The switch applies across the whole site, so search, lists and profiles all follow it.",
  },
  {
    question: "What does my Verification Score mean?",
    answer:
      "It says how trusted an account is within your network, from 0 to 100. GrapeRank works it out from who follows the account, how trusted those people are, and who mutes or reports it. 50 or more means it's highly trusted by the people you're connected to. Somebody else can see a different number for the same account, because their network is different.",
  },
  {
    question: "What do the tiers mean?",
    answer:
      "By default you see three. Verified means the score is over your verified line, which is 2 out of 100 on the Default preset. Unknown is everyone below it, including brand-new accounts. Flagged is covered in the next question. If you'd like more detail, Settings has a longer set that splits the scores above your line into Highly verified (50 and up), Verified (20–49), Neutral (7–19) and Limited (under 7). It's all relative to your network, so someone Highly verified to you might be Neutral to somebody else.",
  },
  {
    question: 'What does "Flagged" mean?',
    answer:
      "The account's score is below your verified line, and at least two accounts you trust have reported it. Being flagged isn't a ban. We show you, and you decide what to do about it.",
  },
  {
    question: "How does GrapeRank calculate trust?",
    answer:
      "It starts from you and follows connections outward: the people you follow, the people they follow, and so on. Each step away counts for less. Mutes and reports bring a score down. Because it starts from you, the scores you get are your own.",
  },
  {
    question: "Why is my score different from what someone else sees?",
    answer:
      "Every score is worked out from the point of view of the person looking. Your network isn't the same as theirs, so the paths between accounts are different and so are the numbers. We built it that way on purpose, so that no central authority decides who is trusted.",
  },
  {
    question: 'What are "hops" in the Network Health chart?',
    answer:
      "Steps between you and someone else. The people you follow are hop 1, the people they follow are hop 2, and so on. The slider sets how far out you're looking.",
  },
  {
    question: "Can I change how my scores are calculated?",
    answer:
      "Yes. In Settings, under Trust perspective, you can pick Relax, Default or Strict. Relax counts more accounts as verified, and Strict counts fewer. Your counts update when you switch. The scores themselves change the next time GrapeRank runs, which you can start from the Dashboard.",
  },
];

const devFaqs = [
  {
    question: "What is NIP-85?",
    answer:
      "NIP-85 (Trusted Assertions) is the part of the Nostr protocol that says how trust scores are published and read. Because the format is shared, any Nostr client can use scores that another service worked out.",
  },
  {
    question: "What does it take to get my client listed on Brainstorm?",
    answer:
      "Your client needs to support NIP-85 Trusted Assertions, with trust shown relative to the person looking. In practice: (1) People can choose their own Trust Anchor. If the client is hardwired to one, everyone is stuck with the same view. (2) Your client reads Trusted Assertion events and uses them to filter, sort or annotate content and profiles. (3) Scores are shown as relative to the person looking, never as universal ratings.",
  },
  {
    question: "What's the difference between full and partial NIP-85 support?",
    answer:
      'With full support, people pick their own Trust Anchor and scores are relative to whoever is looking. With partial support, the client is usually hardwired to one Trust Anchor and shows its point of view as if it were "the" trust score. Partial support is a good start, but it leaves out the best part of NIP-85, which is that two people can trust different accounts.',
  },
  {
    question: "Why let people choose their Trust Anchor?",
    answer:
      "The Trust Anchor is the service that computes the scores. One might run GrapeRank and another something else, with different settings or different signals. If your client only works with one, you've made that choice for everyone who uses it.",
  },
  {
    question: "How do I use Brainstorm as a Trust Anchor?",
    answer:
      "Brainstorm publishes Trusted Assertion events (NIP-85) to Nostr relays. Your client can (1) query for kind 30382 events from the Brainstorm Trust Anchor pubkey, (2) read the trust scores out of them, and (3) show those scores relative to the person using your app. Visit nosfabrica.com for help with integration and to have your client reviewed for listing.",
  },
  {
    question: "Can my client use a different trust algorithm?",
    answer:
      "Yes. NIP-85 says how scores are published and leaves the calculation open. Brainstorm uses GrapeRank, and another Trust Anchor can use any algorithm it likes.",
  },
];

export default function FaqPage() {
  const [, navigate] = useLocation();
  const [expandedFaq, setExpandedFaq] = useState<number | null>(null);

  const [activeTab, setActiveTab] = useUrlParam("tab", ["users", "developers"], "users");

  const handleTabChange = (tab: "users" | "developers") => {
    setActiveTab(tab);
    setExpandedFaq(null);
  };

  const faqs = activeTab === "users" ? userFaqs : devFaqs;

  return (
    <InfoPageLayout testId="page-faq" active="faq">
      <div className={cn(pageWidth("standard"), "py-6 sm:py-8")}>
        <div className="animate-fade-up space-y-6">
          <PageHeader
            kicker="Brainstorm FAQ"
            title={
              <>
                Frequently asked <span className="text-brand-link">questions</span>
              </>
            }
            subtitle={
              activeTab === "users"
                ? "What Verification Scores and tiers mean, and how to change yours."
                : "For client developers adding NIP-85 Trusted Assertions."
            }
            testId="section-faq-header"
          />

          <div
            className="border-brand-accent/12 inline-flex rounded-full border bg-white/70 p-1 shadow-sm backdrop-blur-sm dark:bg-slate-900/70"
            data-testid="tabs-faq"
          >
            <button
              onClick={() => handleTabChange("users")}
              className={`rounded-full px-5 py-2 text-sm font-semibold transition-all duration-200 ${
                activeTab === "users"
                  ? "bg-brand-primary text-white shadow-lg shadow-brand-primary/[0.3]"
                  : "text-slate-500 hover:text-brand-deep dark:text-slate-400"
              }`}
              data-testid="tab-users"
            >
              Using Brainstorm
            </button>
            <button
              onClick={() => handleTabChange("developers")}
              className={`rounded-full px-5 py-2 text-sm font-semibold transition-all duration-200 ${
                activeTab === "developers"
                  ? "bg-brand-primary text-white shadow-lg shadow-brand-primary/[0.3]"
                  : "text-slate-500 hover:text-brand-deep dark:text-slate-400"
              }`}
              data-testid="tab-developers"
            >
              For developers
            </button>
          </div>

          <Card className="group relative overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-100 bg-white shadow-sm ring-1 ring-slate-100 dark:border-slate-800/60 dark:bg-slate-900 dark:ring-slate-800/60">
                  <HelpCircle className="h-4 w-4 text-brand-deep" />
                </div>
                <div>
                  <h2
                    className="text-sm font-bold tracking-tight text-slate-800 dark:text-slate-200"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    {activeTab === "users" ? "Using Brainstorm" : "For developers"}
                  </h2>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {activeTab === "users" ? "Trust and scores" : "NIP-85 integration"}
                  </p>
                </div>
              </div>
            </div>

            <div className="relative space-y-2 p-4 sm:p-5">
              <Motion>
                <AnimatePresence mode="wait">
                  <m.div
                    key={activeTab}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.2 }}
                    className="space-y-2"
                  >
                    {faqs.map((faq, i) => (
                      <m.div
                        key={`${activeTab}-${i}`}
                        className={`relative overflow-hidden rounded-xl transition-all duration-300 ${
                          expandedFaq === i
                            ? "from-brand-accent/8 border border-brand-accent/30 bg-gradient-to-br via-brand-primary/10 to-brand-accent/5 shadow-[0_4px_20px_rgb(var(--brand-accent)/0.1)]"
                            : "border border-slate-200/80 bg-white/60 hover:border-brand-accent/25 hover:bg-white/80 hover:shadow-sm dark:border-slate-800/80 dark:bg-slate-900/60 dark:hover:bg-slate-900/80"
                        }`}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.05 + i * 0.04 }}
                      >
                        {expandedFaq === i && (
                          <m.div
                            className="absolute left-1/4 right-1/4 top-0 h-px bg-gradient-to-r from-transparent via-brand-accent to-transparent"
                            initial={{ opacity: 0, scaleX: 0 }}
                            animate={{ opacity: 1, scaleX: 1 }}
                          />
                        )}

                        <button
                          onClick={() => setExpandedFaq(expandedFaq === i ? null : i)}
                          className="group flex w-full items-center justify-between px-4 py-3.5 text-left sm:px-5"
                          data-testid={`faq-item-${i}`}
                        >
                          <div className="flex items-center gap-3 pr-4">
                            <div
                              className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg transition-all ${
                                expandedFaq === i
                                  ? "border border-brand-accent/30 bg-brand-accent/15 shadow-sm"
                                  : "border-brand-accent/12 border bg-white shadow-sm group-hover:border-brand-accent/25 group-hover:bg-brand-accent/10 dark:bg-slate-900"
                              }`}
                            >
                              {expandedFaq === i ? (
                                <BrainLogo size={14} className="text-brand-deep" />
                              ) : (
                                <span className="font-mono text-[10px] font-bold text-brand-accent/70 group-hover:text-brand-deep">
                                  {String(i + 1).padStart(2, "0")}
                                </span>
                              )}
                            </div>
                            <span
                              className={`text-sm font-semibold transition-colors ${
                                expandedFaq === i
                                  ? "text-brand-deep"
                                  : "text-slate-700 group-hover:text-slate-900 dark:text-slate-200 dark:group-hover:text-slate-100"
                              }`}
                            >
                              {faq.question}
                            </span>
                          </div>
                          <m.div
                            animate={{ rotate: expandedFaq === i ? 180 : 0 }}
                            transition={{ duration: 0.3 }}
                            className="flex-shrink-0"
                          >
                            <ChevronDown
                              className={`h-4 w-4 transition-colors ${
                                expandedFaq === i
                                  ? "text-brand-accent"
                                  : "text-slate-400 group-hover:text-brand-accent dark:text-slate-500"
                              }`}
                            />
                          </m.div>
                        </button>

                        <AnimatePresence>
                          {expandedFaq === i && (
                            <m.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.3, ease: "easeInOut" }}
                              className="overflow-hidden"
                            >
                              <div className="px-4 pb-4 pl-[52px] sm:px-5 sm:pl-[56px]">
                                <p
                                  className="max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-300"
                                  data-testid={`faq-answer-${i}`}
                                >
                                  {faq.answer}
                                </p>
                              </div>
                            </m.div>
                          )}
                        </AnimatePresence>
                      </m.div>
                    ))}
                  </m.div>
                </AnimatePresence>
              </Motion>
            </div>
          </Card>

          <ContactCard />
          <AboutCard />

          {/* Cross-link */}
          <button
            onClick={() => navigate("/nostr")}
            className="group flex w-full items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 text-left transition-all hover:border-brand-accent/40 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900"
            data-testid="link-to-nostr"
          >
            <div>
              <p className="mb-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-brand-accent">
                Keep reading
              </p>
              <p className="text-base font-semibold text-slate-900 dark:text-slate-100">What Nostr is</p>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">The network Brainstorm runs on</p>
            </div>
            <ArrowRight className="h-5 w-5 shrink-0 text-brand-accent transition-transform group-hover:translate-x-1" />
          </button>
        </div>
      </div>
    </InfoPageLayout>
  );
}
