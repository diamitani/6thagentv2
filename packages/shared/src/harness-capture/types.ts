export type HarnessMessageRole = "user" | "assistant" | "system" | "tool";
export type HarnessCategorySource = "heuristic" | "rostr" | "manual";
export type HarnessUsageStatus = "ok" | "error" | "unsupported" | "unavailable" | "paused";
export type HarnessMasterChatRuntime = "rostr" | "local" | "local-fallback";
export type HarnessSyncSource = "local" | "provider" | "rostr" | "composio";

export interface HarnessCaptureMessage {
  role: HarnessMessageRole;
  content: string;
  createdAt: string | null;
}

export interface NormalizedHarnessConversation {
  externalId: string;
  harness: string;
  title: string;
  model: string | null;
  startedAt: string | null;
  activityAt: string | null;
  inputTokens: number;
  outputTokens: number;
  costCents: number;
  costEstimated: boolean;
  messages: HarnessCaptureMessage[];
  metadata: Record<string, unknown>;
}

export interface HarnessClassification {
  slug: string;
  confidence: number;
  reason: string;
  tags: string[];
  source: HarnessCategorySource;
}

export interface HarnessUsageCard {
  id: string;
  harness: string;
  harnessLabel: string;
  provider: string;
  label: string;
  remaining: number | null;
  limit: number | null;
  used: number | null;
  unit: string | null;
  remainingPercent: number | null;
  resetsAt: string | null;
  costCents: number;
  status: HarnessUsageStatus;
  source: string;
  detail: string | null;
  checkedAt: string;
}

export interface HarnessCategoryBreakdown {
  slug: string;
  name: string;
  count: number;
  share: number;
  tokenShare: number;
  costShare: number;
  tokens: number;
  costCents: number;
  recentActivityAt: string | null;
}

export interface HarnessMasterChatScope {
  categoryIds?: string[];
  harnesses?: string[];
  conversationIds?: string[];
}

export interface HarnessMasterChatContextItem {
  id: string;
  title: string;
  harness: string;
  categorySlug: string | null;
  categoryName: string | null;
  excerpt: string;
  activityAt: string | null;
  tokens: number;
  costCents: number;
}

export interface HarnessMasterChatSnapshot {
  now: string;
  usage: HarnessUsageCard[];
  conversations: HarnessMasterChatContextItem[];
}

export interface HarnessMasterChatAnswer {
  runtime: HarnessMasterChatRuntime;
  answer: string;
  error?: string;
}

export interface HarnessCaptureSourceView {
  id: string;
  kind: string;
  externalKey: string;
  adapterType: string | null;
  provider: string | null;
  label: string;
  status: string;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface HarnessCaptureConversationView {
  id: string;
  harness: string;
  harnessLabel: string;
  title: string;
  model: string | null;
  startedAt: string | null;
  activityAt: string;
  inputTokens: number;
  outputTokens: number;
  costCents: number;
  costEstimated: boolean;
  categoryId: string | null;
  categorySlug: string | null;
  categoryName: string | null;
  categoryConfidence: number;
  categoryReason: string | null;
  categorySource: string;
  categoryOverride: boolean;
  tags: string[];
  metadata: Record<string, unknown>;
}

export interface HarnessCaptureCategoryView {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  isDefault: boolean;
}

export interface HarnessCaptureDashboard {
  adapters: Array<{ type: string; label: string; provider: string }>;
  sources: HarnessCaptureSourceView[];
  usage: HarnessUsageCard[];
  categories: HarnessCaptureCategoryView[];
  breakdown: HarnessCategoryBreakdown[];
  conversations: HarnessCaptureConversationView[];
  connections: {
    rostr: { configured: boolean; baseUrl: string };
    composio: { configured: boolean };
  };
}

export interface HarnessCaptureSyncResult {
  imported: number;
  updated: number;
  errors: Array<{ source: string; message: string }>;
}
