import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, MessageSquareText, RadioTower } from "lucide-react";
import {
  HARNESS_PLATFORM_SHOWCASE,
  HARNESS_PREVIEW_CONVERSATIONS,
  HARNESS_PREVIEW_QUOTAS,
} from "@paperclipai/shared";
import { Link } from "@/lib/router";
import { useCompany } from "../context/CompanyContext";
import { QuotaRing } from "../components/harness-capture/QuotaRing";

const STEPS = [
  { n: "01", title: "Connect sources", body: "Local harness runs, provider quota, Composio accounts, and Rostr projects land in one company-scoped store." },
  { n: "02", title: "Import the rest", body: "Where a consumer chat has no API, upload ChatGPT, Claude, Grok, or Cursor exports and they sit beside live threads." },
  { n: "03", title: "Categorize", body: "Rostr classifies each conversation when a key is set. A keyword fallback keeps categories useful before that." },
  { n: "04", title: "Ask Master Chat", body: "Scope a session to a harness, category, or thread. Rostr runs the question. Local mode answers from the store when it cannot." },
];

export function HarnessLanding() {
  const reduce = useReducedMotion();
  const { selectedCompany, companies } = useCompany();
  const company = selectedCompany ?? companies[0] ?? null;
  const dashboardHref = company ? `/${company.issuePrefix}/harness` : "/auth";
  const [selected, setSelected] = useState<string>("all");
  const preview = useMemo(
    () => HARNESS_PREVIEW_CONVERSATIONS.filter((item) => selected === "all" || item.harness === selected || item.category.toLowerCase().includes(selected)),
    [selected],
  );
  const rise = reduce ? undefined : { opacity: 0, y: 16 };

  return (
    <div className="harness-stage harness-mesh min-h-screen">
      <header className="harness-nav">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <Link to="/landing" className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            <RadioTower className="size-4" aria-hidden="true" />
            Harness Capture
          </Link>
          <nav className="hidden items-center gap-6 text-sm harness-muted md:flex">
            <a href="#platforms">Platforms</a>
            <a href="#master-chat">Master Chat</a>
            <a href="#workflow">Workflow</a>
          </nav>
          <Link to={dashboardHref} className="harness-solid rounded-full px-4 py-2 text-sm font-medium">
            Open dashboard
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 pb-24">
        <motion.section
          className="grid items-center gap-12 py-16 lg:grid-cols-2 lg:py-24"
          initial={rise}
          animate={reduce ? undefined : { opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        >
          <div>
            <p className="harness-kicker text-xs font-medium">One control plane for every agent conversation</p>
            <h1 className="mt-4 max-w-xl text-5xl font-semibold tracking-tight text-balance">
              See what every harness still has left, and what it already said.
            </h1>
            <p className="harness-muted mt-6 max-w-lg text-lg leading-relaxed">
              Harness Capture gathers Claude Code, Codex, Cursor, Gemini, Grok, Hermes, OpenClaw, OpenCode, Pi, PAL Cloudflare, Kimi, Composio, and Rostr into one categorized library.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to={dashboardHref} className="harness-solid inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-medium">
                Go to the dashboard <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <a href="#workflow" className="harness-ghost inline-flex rounded-full px-5 py-3 text-sm">
                How capture works
              </a>
            </div>
          </div>

          <div className="harness-glass harness-rise rounded-3xl p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-medium">Live preview</p>
              <p className="harness-faint text-xs">Sample data, not your company</p>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              {HARNESS_PREVIEW_QUOTAS.map((item) => (
                <button
                  key={item.harness}
                  type="button"
                  className="harness-chip rounded-2xl p-3 text-left"
                  data-active={selected === item.harness}
                  onClick={() => setSelected(selected === item.harness ? "all" : item.harness)}
                >
                  <QuotaRing percent={item.remainingPercent} label={item.label} detail="Quota remaining" />
                </button>
              ))}
            </div>
            <div className="mt-4 space-y-2">
              {(preview.length > 0 ? preview : HARNESS_PREVIEW_CONVERSATIONS).map((item) => (
                <button
                  key={item.title}
                  type="button"
                  className="harness-transcript flex w-full items-start justify-between gap-3 p-3 text-left"
                  onClick={() => setSelected(item.harness)}
                >
                  <span>
                    <span className="block text-sm font-medium">{item.title}</span>
                    <span className="harness-faint mt-1 block text-xs">{item.excerpt}</span>
                  </span>
                  <span className="harness-chip shrink-0 rounded-full px-2 py-1 text-xs">{item.category}</span>
                </button>
              ))}
            </div>
          </div>
        </motion.section>

        <section className="grid gap-4 md:grid-cols-6">
          <article className="harness-glass rounded-3xl p-6 md:col-span-4">
            <p className="harness-kicker text-xs">Usage left</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight">Quota, reset, and spend on one card.</h2>
            <p className="harness-muted mt-3 max-w-xl text-sm leading-relaxed">
              Provider windows from the existing quota probes sit next to agent budgets and recorded cost. Remaining percent, reset time, and sync health stay visible without opening each harness.
            </p>
          </article>
          <article className="harness-glass rounded-3xl p-6 md:col-span-2">
            <p className="harness-kicker text-xs">Categories</p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight">Eight defaults, plus yours.</h2>
            <p className="harness-muted mt-3 text-sm">Engineering, GTM, product, operations, research, content, personal, and uncategorized.</p>
          </article>
          <article className="harness-glass rounded-3xl p-6 md:col-span-2">
            <p className="harness-kicker text-xs">Imports</p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight">JSON and Markdown exports.</h2>
            <p className="harness-muted mt-3 text-sm">ChatGPT conversations.json, Claude.ai exports, and Grok or Cursor transcripts.</p>
          </article>
          <article className="harness-glass flex flex-col justify-between rounded-3xl p-6 md:col-span-4">
            <div>
              <p className="harness-kicker text-xs">Company scoped</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight">Nothing crosses a company boundary.</h2>
            </div>
            <p className="harness-muted mt-4 max-w-xl text-sm leading-relaxed">
              Keys stay in environment variables or the existing encrypted connection store. The dashboard reads only the company you already have open.
            </p>
          </article>
        </section>

        <section id="platforms" className="py-20">
          <p className="harness-kicker text-xs">Supported harnesses and platforms</p>
          <h2 className="mt-3 max-w-2xl text-4xl font-semibold tracking-tight">Thirteen adapters, then the connectors around them.</h2>
          <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {HARNESS_PLATFORM_SHOWCASE.map((item) => (
              <button
                key={item.id}
                type="button"
                className="harness-glass rounded-2xl p-4 text-left"
                onClick={() => setSelected(item.id)}
              >
                <p className="harness-faint text-xs">{item.group}</p>
                <p className="mt-2 text-base font-medium">{item.label}</p>
                <p className="harness-muted mt-1 text-xs">{item.detail}</p>
              </button>
            ))}
          </div>
        </section>

        <section id="master-chat" className="grid items-center gap-8 lg:grid-cols-2">
          <div>
            <p className="harness-kicker text-xs">Master Chat Agent</p>
            <h2 className="mt-3 text-4xl font-semibold tracking-tight">Ask across the whole library.</h2>
            <p className="harness-muted mt-4 text-base leading-relaxed">
              “Which harness has the most quota left today?” “Summarize GTM conversations from this week.” “Find every thread where we discussed PAL Cloudflare.”
            </p>
            <p className="harness-muted mt-4 text-sm leading-relaxed">
              Questions run through Rostr with assembled context. Without a Rostr key, the same screen answers from the local store and labels that mode.
            </p>
            <Link to={dashboardHref} className="harness-ghost mt-6 inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm">
              <MessageSquareText className="size-4" aria-hidden="true" />
              Open Master Chat
            </Link>
          </div>
          <div className="harness-glass rounded-3xl p-6">
            <p className="harness-faint text-xs">Local mode · sample</p>
            <p className="mt-4 text-sm">Which harness has the most quota left today?</p>
            <div className="harness-transcript mt-4 p-4 text-sm leading-relaxed">
              Cursor has the most quota left in this preview: 88% remaining. Open the dashboard to ask the same question against captured usage.
            </div>
          </div>
        </section>

        <section id="workflow" className="py-20">
          <p className="harness-kicker text-xs">Workflow</p>
          <h2 className="mt-3 text-4xl font-semibold tracking-tight">From a harness run to an answer.</h2>
          <ol className="mt-8 grid gap-4 md:grid-cols-4">
            {STEPS.map((step) => (
              <li key={step.n} className="harness-glass rounded-2xl p-5">
                <p className="harness-kicker text-xs font-medium">{step.n}</p>
                <h3 className="mt-3 text-lg font-semibold">{step.title}</h3>
                <p className="harness-muted mt-2 text-sm leading-relaxed">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="harness-glass flex flex-col items-start justify-between gap-6 rounded-3xl p-8 md:flex-row md:items-center">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight">Start from the conversations you already have.</h2>
            <p className="harness-muted mt-2 text-sm">Sync, import an export, or ask Master Chat. The store is empty until you do.</p>
          </div>
          <Link to={dashboardHref} className="harness-solid inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-medium">
            Enter Harness Capture <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </section>
      </main>
    </div>
  );
}
