import type { AiConnectionUsage } from "../ai-connection-usage.js";
import type { ProviderQuotaResult } from "../types/quota.js";
import { harnessForProvider, harnessLabel, providerForHarness } from "./catalog.js";
import type { HarnessCategoryBreakdown, HarnessUsageCard, HarnessUsageStatus } from "./types.js";

const ESTIMATE_CENTS_PER_MILLION: Record<string, number> = {
  anthropic: 1500,
  openai: 800,
  xai: 500,
  gemini: 250,
  openrouter: 600,
  default: 400,
};

export function estimateCostCents(provider: string, inputTokens: number, outputTokens: number): number {
  const rate = ESTIMATE_CENTS_PER_MILLION[provider] ?? ESTIMATE_CENTS_PER_MILLION.default!;
  return Math.round(((inputTokens + outputTokens) / 1_000_000) * rate);
}

function percent(value: number | null): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function card(input: HarnessUsageCard): HarnessUsageCard {
  return input;
}

export function usageCardsFromQuota(results: ProviderQuotaResult[], checkedAt: string): HarnessUsageCard[] {
  const cards: HarnessUsageCard[] = [];
  for (const result of results) {
    const harness = harnessForProvider(result.provider);
    if (!result.ok || result.windows.length === 0) {
      cards.push(card({
        id: `${harness}:${result.provider}:quota`,
        harness,
        harnessLabel: harnessLabel(harness),
        provider: result.provider,
        label: "Quota",
        remaining: null,
        limit: null,
        used: null,
        unit: null,
        remainingPercent: null,
        resetsAt: null,
        costCents: 0,
        status: "error",
        source: result.source ?? "provider_quota",
        detail: result.error ?? "Quota is unavailable.",
        checkedAt,
      }));
      continue;
    }
    for (const window of result.windows) {
      const remainingPercent = window.usedPercent == null ? null : percent(100 - window.usedPercent);
      cards.push(card({
        id: `${harness}:${result.provider}:${window.label}`,
        harness,
        harnessLabel: harnessLabel(harness),
        provider: result.provider,
        label: window.label,
        remaining: null,
        limit: null,
        used: window.usedPercent == null ? null : Math.round(window.usedPercent),
        unit: window.usedPercent == null ? null : "percent",
        remainingPercent,
        resetsAt: window.resetsAt,
        costCents: 0,
        status: "ok",
        source: result.source ?? "provider_quota",
        detail: window.detail ?? window.valueLabel,
        checkedAt,
      }));
    }
  }
  return cards;
}

export function usageCardsFromConnectionUsage(usage: AiConnectionUsage): HarnessUsageCard[] {
  const harness = harnessForProvider(usage.provider);
  if (usage.limits.length === 0) {
    return [card({
      id: `${harness}:${usage.provider}:account`,
      harness,
      harnessLabel: harnessLabel(harness),
      provider: usage.provider,
      label: usage.planType ?? "Account",
      remaining: usage.overage?.remaining ?? null,
      limit: usage.overage?.limit ?? null,
      used: usage.overage?.used ?? null,
      unit: usage.overage?.unit ?? null,
      remainingPercent: null,
      resetsAt: null,
      costCents: 0,
      status: usage.status === "ok" ? "ok" : usage.status === "unsupported" ? "unsupported" : "unavailable",
      source: usage.source ?? "ai_connection",
      detail: usage.message ?? null,
      checkedAt: usage.checkedAt,
    })];
  }
  return usage.limits.map((limit) => card({
    id: `${usage.connectionId}:${limit.id}`,
    harness,
    harnessLabel: harnessLabel(harness),
    provider: usage.provider,
    label: limit.label,
    remaining: limit.remaining == null ? null : Math.round(limit.remaining),
    limit: limit.limit == null ? null : Math.round(limit.limit),
    used: limit.used == null ? null : Math.round(limit.used),
    unit: limit.unit,
    remainingPercent: percent(limit.remainingPercent),
    resetsAt: limit.resetsAt,
    costCents: 0,
    status: limit.limitReached ? "paused" : usage.status === "ok" ? "ok" : "unavailable",
    source: usage.source ?? "ai_connection",
    detail: usage.planType,
    checkedAt: usage.checkedAt,
  }));
}

export function usageCardsFromAgentBudgets(agents: Array<{
  adapterType: string;
  name: string;
  budgetMonthlyCents: number;
  spentMonthlyCents: number;
}>, checkedAt: string): HarnessUsageCard[] {
  return agents.filter((agent) => agent.budgetMonthlyCents > 0).map((agent) => {
    const remaining = Math.max(0, agent.budgetMonthlyCents - agent.spentMonthlyCents);
    const provider = providerForHarness(agent.adapterType);
    return card({
      id: `budget:${agent.adapterType}:${agent.name}`,
      harness: agent.adapterType,
      harnessLabel: harnessLabel(agent.adapterType),
      provider,
      label: `${agent.name} budget`,
      remaining,
      limit: agent.budgetMonthlyCents,
      used: agent.spentMonthlyCents,
      unit: "cents",
      remainingPercent: percent((remaining / agent.budgetMonthlyCents) * 100),
      resetsAt: null,
      costCents: agent.spentMonthlyCents,
      status: agent.spentMonthlyCents >= agent.budgetMonthlyCents ? "paused" : "ok",
      source: "agent_budget",
      detail: "Monthly agent budget remaining.",
      checkedAt,
    });
  });
}

export function mergeUsageCards(cards: HarnessUsageCard[], costs: Array<{ provider: string; costCents: number }>): HarnessUsageCard[] {
  const byId = new Map<string, HarnessUsageCard>();
  for (const item of cards) byId.set(item.id, { ...item });
  for (const cost of costs) {
    const matches = [...byId.values()].filter((item) => item.provider === cost.provider);
    if (matches.length === 0) {
      const harness = harnessForProvider(cost.provider);
      byId.set(`cost:${cost.provider}`, card({
        id: `cost:${cost.provider}`,
        harness,
        harnessLabel: harnessLabel(harness),
        provider: cost.provider,
        label: "Recorded spend",
        remaining: null,
        limit: null,
        used: null,
        unit: "cents",
        remainingPercent: null,
        resetsAt: null,
        costCents: cost.costCents,
        status: "ok",
        source: "cost_events",
        detail: "Sum of recorded cost events.",
        checkedAt: new Date(0).toISOString(),
      }));
      continue;
    }
    const share = Math.round(cost.costCents / matches.length);
    for (const match of matches) {
      const current = byId.get(match.id)!;
      current.costCents = Math.max(current.costCents, share);
    }
  }
  return [...byId.values()];
}

export function mostQuotaRemaining(cards: HarnessUsageCard[]): HarnessUsageCard | null {
  const ranked = cards.filter((item) => item.remainingPercent != null || (item.remaining != null && item.limit));
  if (ranked.length === 0) return null;
  return [...ranked].sort((left, right) => {
    const leftScore = left.remainingPercent ?? (left.limit ? (left.remaining ?? 0) / left.limit * 100 : 0);
    const rightScore = right.remainingPercent ?? (right.limit ? (right.remaining ?? 0) / right.limit * 100 : 0);
    return rightScore - leftScore;
  })[0] ?? null;
}

export function buildCategoryBreakdown(conversations: Array<{
  categorySlug: string;
  categoryName: string;
  tokens: number;
  costCents: number;
  activityAt: string | null;
}>, categories: Array<{ slug: string; name: string }>): HarnessCategoryBreakdown[] {
  const totals = conversations.reduce((sum, item) => ({
    count: sum.count + 1,
    tokens: sum.tokens + item.tokens,
    costCents: sum.costCents + item.costCents,
  }), { count: 0, tokens: 0, costCents: 0 });
  const grouped = new Map<string, HarnessCategoryBreakdown>();
  for (const category of categories) {
    grouped.set(category.slug, {
      slug: category.slug,
      name: category.name,
      count: 0,
      share: 0,
      tokenShare: 0,
      costShare: 0,
      tokens: 0,
      costCents: 0,
      recentActivityAt: null,
    });
  }
  for (const conversation of conversations) {
    const current = grouped.get(conversation.categorySlug) ?? {
      slug: conversation.categorySlug,
      name: conversation.categoryName,
      count: 0,
      share: 0,
      tokenShare: 0,
      costShare: 0,
      tokens: 0,
      costCents: 0,
      recentActivityAt: null,
    };
    current.count += 1;
    current.tokens += conversation.tokens;
    current.costCents += conversation.costCents;
    if (conversation.activityAt && (!current.recentActivityAt || conversation.activityAt > current.recentActivityAt)) {
      current.recentActivityAt = conversation.activityAt;
    }
    grouped.set(conversation.categorySlug, current);
  }
  return [...grouped.values()].map((item) => ({
    ...item,
    share: totals.count === 0 ? 0 : Math.round((item.count / totals.count) * 1000) / 10,
    tokenShare: totals.tokens === 0 ? 0 : Math.round((item.tokens / totals.tokens) * 1000) / 10,
    costShare: totals.costCents === 0 ? 0 : Math.round((item.costCents / totals.costCents) * 1000) / 10,
  })).sort((left, right) => right.count - left.count || left.name.localeCompare(right.name));
}

export function usageStatusRank(status: HarnessUsageStatus): number {
  if (status === "ok") return 0;
  if (status === "paused") return 1;
  if (status === "unavailable") return 2;
  if (status === "unsupported") return 3;
  return 4;
}
