export const DEFAULT_ROSTR_API_URL = "https://rostr-platform.vercel.app";

export interface HarnessAdapterCatalogEntry {
  type: string;
  label: string;
  provider: string;
  packageName: string;
}

/** The 13 adapter packages under packages/adapters, including the Hermes gateway shim. */
export const HARNESS_ADAPTERS: readonly HarnessAdapterCatalogEntry[] = [
  { type: "claude_local", label: "Claude Code", provider: "anthropic", packageName: "claude-local" },
  { type: "codex_local", label: "Codex", provider: "openai", packageName: "codex-local" },
  { type: "cursor", label: "Cursor", provider: "cursor", packageName: "cursor-local" },
  { type: "cursor_cloud", label: "Cursor Cloud", provider: "cursor", packageName: "cursor-cloud" },
  { type: "gemini_local", label: "Gemini", provider: "gemini", packageName: "gemini-local" },
  { type: "grok_local", label: "Grok", provider: "xai", packageName: "grok-local" },
  { type: "hermes_local", label: "Hermes", provider: "hermes", packageName: "hermes" },
  { type: "hermes_gateway", label: "Hermes Gateway", provider: "hermes", packageName: "hermes-gateway" },
  { type: "openclaw_gateway", label: "OpenClaw", provider: "openclaw", packageName: "openclaw-gateway" },
  { type: "opencode_local", label: "OpenCode", provider: "opencode", packageName: "opencode-local" },
  { type: "pi_local", label: "Pi", provider: "pi", packageName: "pi-local" },
  { type: "pal_cloudflare", label: "PAL Cloudflare", provider: "cloudflare", packageName: "pal-cloudflare" },
  { type: "kimi_local", label: "Kimi", provider: "kimi", packageName: "kimi-local" },
] as const;

export interface HarnessPlatformShowcaseItem {
  id: string;
  label: string;
  group: "Harness" | "Connector" | "Runtime" | "Import";
  detail: string;
}

export const HARNESS_PLATFORM_SHOWCASE: readonly HarnessPlatformShowcaseItem[] = [
  ...HARNESS_ADAPTERS.map((entry) => ({
    id: entry.type,
    label: entry.label,
    group: "Harness" as const,
    detail: entry.provider,
  })),
  { id: "composio", label: "Composio", group: "Connector", detail: "Connected toolkits" },
  { id: "rostr", label: "Rostr", group: "Runtime", detail: "Runs and usage" },
  { id: "consumer-import", label: "Consumer imports", group: "Import", detail: "ChatGPT, Claude, Grok, Cursor" },
];

export interface HarnessCategoryDefinition {
  slug: string;
  name: string;
  description: string;
  keywords: readonly string[];
}

export const DEFAULT_HARNESS_CATEGORIES: readonly HarnessCategoryDefinition[] = [
  {
    slug: "engineering",
    name: "Engineering & Code",
    description: "Implementation, reviews, incidents, and technical design.",
    keywords: ["code", "bug", "pull request", "typescript", "api", "deploy", "refactor", "compile", "test", "worker", "cloudflare"],
  },
  {
    slug: "gtm",
    name: "GTM & Sales",
    description: "Pipeline, customers, pricing, and go-to-market work.",
    keywords: ["sales", "customer", "pipeline", "demo", "pricing", "gtm", "lead", "revenue", "prospect"],
  },
  {
    slug: "product",
    name: "Product & Strategy",
    description: "Roadmaps, priorities, and product decisions.",
    keywords: ["roadmap", "strategy", "product", "priority", "okr", "spec", "launch plan"],
  },
  {
    slug: "operations",
    name: "Operations & Admin",
    description: "Scheduling, finance admin, and internal operations.",
    keywords: ["invoice", "schedule", "ops", "admin", "hiring", "payroll", "vendor"],
  },
  {
    slug: "research",
    name: "Research & Learning",
    description: "Investigation, comparison, and learning notes.",
    keywords: ["research", "paper", "learn", "study", "compare", "analysis", "literature"],
  },
  {
    slug: "content",
    name: "Content & Creative",
    description: "Writing, brand, and creative production.",
    keywords: ["blog", "copy", "tweet", "video", "design", "brand", "headline", "script"],
  },
  {
    slug: "personal",
    name: "Personal",
    description: "Private notes that are not company work.",
    keywords: ["personal", "family", "vacation", "health", "birthday"],
  },
  {
    slug: "uncategorized",
    name: "Uncategorized",
    description: "Not enough signal to choose a category yet.",
    keywords: [],
  },
];

export function harnessLabel(type: string): string {
  return HARNESS_ADAPTERS.find((entry) => entry.type === type)?.label ?? type;
}

export function providerForHarness(type: string): string {
  return HARNESS_ADAPTERS.find((entry) => entry.type === type)?.provider ?? type;
}

export function harnessForProvider(provider: string): string {
  return HARNESS_ADAPTERS.find((entry) => entry.provider === provider)?.type ?? provider;
}

export function slugifyCategoryName(name: string): string {
  const slug = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return slug || "category";
}

export interface HarnessPreviewQuota {
  harness: string;
  label: string;
  remainingPercent: number;
}

export interface HarnessPreviewConversation {
  title: string;
  harness: string;
  category: string;
  excerpt: string;
}

/** Sample preview only. The dashboard replaces this with captured company data. */
export const HARNESS_PREVIEW_QUOTAS: readonly HarnessPreviewQuota[] = [
  { harness: "claude_local", label: "Claude Code", remainingPercent: 72 },
  { harness: "codex_local", label: "Codex", remainingPercent: 41 },
  { harness: "cursor", label: "Cursor", remainingPercent: 88 },
  { harness: "grok_local", label: "Grok", remainingPercent: 63 },
];

export const HARNESS_PREVIEW_CONVERSATIONS: readonly HarnessPreviewConversation[] = [
  { title: "PAL Cloudflare retry budget", harness: "pal_cloudflare", category: "Engineering & Code", excerpt: "The worker retried the same deploy after the quota window reset." },
  { title: "Enterprise demo follow-up", harness: "codex_local", category: "GTM & Sales", excerpt: "Pricing questions from the pipeline review and the next customer demo." },
  { title: "Roadmap tradeoffs for capture", harness: "cursor", category: "Product & Strategy", excerpt: "One store for harness transcripts, categories, and remaining quota." },
  { title: "Weekly research notes", harness: "gemini_local", category: "Research & Learning", excerpt: "Compared provider usage APIs and consumer chat export shapes." },
];
