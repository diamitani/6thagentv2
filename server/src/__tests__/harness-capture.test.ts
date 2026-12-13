import { describe, expect, it, vi } from "vitest";
import {
  HARNESS_ADAPTERS,
  answerMasterChatLocally,
  buildCategoryBreakdown,
  classifyWithHeuristics,
  estimateCostCents,
  executeMasterChat,
  mergeConversationBatch,
  mergeUsageCards,
  parseConsumerExport,
  parseSseText,
  resolveClassification,
  rostrClassify,
  usageCardsFromConnectionUsage,
  usageCardsFromQuota,
  type AiConnectionUsage,
  type HarnessMasterChatSnapshot,
  type ProviderQuotaResult,
} from "@paperclipai/shared";

const NOW = "2026-12-13T00:00:00.000Z";

function snapshot(): HarnessMasterChatSnapshot {
  return {
    now: NOW,
    usage: [
      {
        id: "cursor",
        harness: "cursor",
        harnessLabel: "Cursor",
        provider: "cursor",
        label: "5h",
        remaining: null,
        limit: null,
        used: 12,
        unit: "percent",
        remainingPercent: 88,
        resetsAt: "2026-12-13T05:00:00.000Z",
        costCents: 0,
        status: "ok",
        source: "provider_quota",
        detail: null,
        checkedAt: NOW,
      },
      {
        id: "codex",
        harness: "codex_local",
        harnessLabel: "Codex",
        provider: "openai",
        label: "5h",
        remaining: null,
        limit: null,
        used: 70,
        unit: "percent",
        remainingPercent: 30,
        resetsAt: null,
        costCents: 0,
        status: "ok",
        source: "provider_quota",
        detail: null,
        checkedAt: NOW,
      },
    ],
    conversations: [
      {
        id: "1",
        title: "Enterprise demo follow-up",
        harness: "codex_local",
        categorySlug: "gtm",
        categoryName: "GTM & Sales",
        excerpt: "Pricing questions from the pipeline review.",
        activityAt: "2026-12-12T12:00:00.000Z",
        tokens: 100,
        costCents: 20,
      },
      {
        id: "2",
        title: "PAL Cloudflare retry budget",
        harness: "pal_cloudflare",
        categorySlug: "engineering",
        categoryName: "Engineering & Code",
        excerpt: "The worker retried the deploy.",
        activityAt: "2026-12-11T12:00:00.000Z",
        tokens: 40,
        costCents: 5,
      },
    ],
  };
}

describe("harness capture catalog", () => {
  it("lists the 13 adapter packages", () => {
    expect(HARNESS_ADAPTERS).toHaveLength(13);
    expect(HARNESS_ADAPTERS.map((entry) => entry.packageName).sort()).toEqual([
      "claude-local",
      "codex-local",
      "cursor-cloud",
      "cursor-local",
      "gemini-local",
      "grok-local",
      "hermes",
      "hermes-gateway",
      "kimi-local",
      "openclaw-gateway",
      "opencode-local",
      "pal-cloudflare",
      "pi-local",
    ]);
  });
});

describe("consumer export parsing", () => {
  it("reads a ChatGPT conversations.json export", () => {
    const parsed = parseConsumerExport("conversations.json", JSON.stringify([{
      title: "Ship the worker",
      create_time: 1_700_000_000,
      mapping: {
        a: { message: { author: { role: "user" }, content: { parts: ["Fix the timeout"] }, create_time: 1 } },
        b: { message: { author: { role: "assistant" }, content: { parts: ["I will patch the retry."] }, create_time: 2 } },
      },
    }]));
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.harness).toBe("chatgpt_export");
    expect(parsed[0]?.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(parsed[0]?.title).toBe("Ship the worker");
  });

  it("reads a Claude.ai export", () => {
    const parsed = parseConsumerExport("claude-export.json", JSON.stringify([{
      uuid: "claude-1",
      name: "Research notes",
      chat_messages: [
        { sender: "human", text: "Compare the papers", created_at: "2026-12-01T00:00:00.000Z" },
        { sender: "assistant", text: "The second paper is the closer match.", created_at: "2026-12-01T00:01:00.000Z" },
      ],
    }]));
    expect(parsed[0]?.harness).toBe("claude_export");
    expect(parsed[0]?.externalId).toBe("claude-1");
    expect(parsed[0]?.messages[0]?.content).toContain("papers");
  });

  it("reads a Markdown Grok or Cursor transcript and merges duplicates", () => {
    const parsed = parseConsumerExport("cursor-thread.md", "# PAL Cloudflare\n**User:** Where did we discuss the worker?\n**Assistant:** In the retry thread.\n");
    expect(parsed[0]?.harness).toBe("cursor");
    expect(parsed[0]?.messages).toHaveLength(2);
    const merged = mergeConversationBatch([parsed[0]!, { ...parsed[0]!, inputTokens: 10, outputTokens: 5, messages: [{ role: "user", content: "Again", createdAt: null }] }]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.inputTokens).toBe(10);
    expect(merged[0]?.messages).toHaveLength(3);
  });
});

describe("categorization", () => {
  it("falls back to keywords and uncategorized", () => {
    expect(classifyWithHeuristics("Please refactor the TypeScript API and add a test").slug).toBe("engineering");
    expect(classifyWithHeuristics("hello there").slug).toBe("uncategorized");
    expect(classifyWithHeuristics("hello there").confidence).toBeLessThan(40);
  });

  it("prefers a Rostr classification and falls back when it is missing", () => {
    const remote = { slug: "gtm", confidence: 80, reason: "Pipeline language.", tags: ["sales"], source: "rostr" as const };
    expect(resolveClassification("pricing demo", remote).source).toBe("rostr");
    expect(resolveClassification("write the blog headline", null).slug).toBe("content");
  });
});

describe("usage aggregation", () => {
  it("normalizes provider quota and connection usage into remaining percent", () => {
    const quota: ProviderQuotaResult[] = [{
      provider: "anthropic",
      ok: true,
      windows: [{ label: "5h", usedPercent: 25, resetsAt: "2026-12-13T05:00:00.000Z", valueLabel: null }],
    }];
    const cards = usageCardsFromQuota(quota, NOW);
    expect(cards[0]?.remainingPercent).toBe(75);
    expect(cards[0]?.harness).toBe("claude_local");
    const usage: AiConnectionUsage = {
      connectionId: "conn",
      grantId: "grant",
      provider: "openai",
      method: "api_key",
      status: "ok",
      checkedAt: NOW,
      source: "openai",
      planType: "plus",
      limits: [{
        id: "primary",
        label: "Primary",
        scope: null,
        windowDurationSeconds: 18000,
        resetsAt: null,
        usedPercent: 10,
        remainingPercent: 90,
        used: 10,
        limit: 100,
        remaining: 90,
        unit: "percent",
        limitReached: false,
        allowed: true,
      }],
      overage: null,
    };
    expect(usageCardsFromConnectionUsage(usage)[0]?.remainingPercent).toBe(90);
    const merged = mergeUsageCards(cards, [{ provider: "anthropic", costCents: 250 }]);
    expect(merged.find((card) => card.provider === "anthropic")?.costCents).toBe(250);
    expect(estimateCostCents("anthropic", 1_000_000, 0)).toBe(1500);
  });

  it("builds category share from captured conversations", () => {
    const breakdown = buildCategoryBreakdown([
      { categorySlug: "gtm", categoryName: "GTM & Sales", tokens: 75, costCents: 30, activityAt: NOW },
      { categorySlug: "engineering", categoryName: "Engineering & Code", tokens: 25, costCents: 10, activityAt: NOW },
    ], [
      { slug: "gtm", name: "GTM & Sales" },
      { slug: "engineering", name: "Engineering & Code" },
    ]);
    expect(breakdown[0]?.share).toBe(50);
    expect(breakdown.find((item) => item.slug === "gtm")?.tokenShare).toBe(75);
  });
});

describe("master chat", () => {
  it("answers quota, category, and search questions locally", () => {
    const data = snapshot();
    expect(answerMasterChatLocally("Which harness has the most quota left today?", data).answer).toContain("Cursor");
    expect(answerMasterChatLocally("Summarize all GTM conversations from this week", data).answer).toContain("Enterprise demo");
    expect(answerMasterChatLocally("Find every thread where we discussed PAL Cloudflare", data).answer).toContain("PAL Cloudflare");
  });

  it("parses Rostr SSE and uses the local answer when Rostr is not configured", async () => {
    expect(parseSseText('data: {"delta":"Hello "}\n\ndata: {"choices":[{"delta":{"content":"world"}}]}\n\ndata: [DONE]\n')).toBe("Hello world");
    const local = answerMasterChatLocally("Which harness has the most quota left today?", snapshot());
    await expect(executeMasterChat({ question: "quota", snapshot: snapshot(), config: null, localAnswer: local })).resolves.toMatchObject({ runtime: "local" });
  });

  it("streams a Rostr run and falls back when the runtime fails", async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (String(url).endsWith("/api/v1/context/assemble")) {
        return new Response(JSON.stringify({ text: "assembled context" }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response('data: {"delta":"Cursor has 88% left."}\n\n', { status: 200, headers: { "content-type": "text/event-stream" } });
    }) as unknown as typeof fetch;
    const answer = await executeMasterChat({
      question: "Which harness has the most quota left today?",
      snapshot: snapshot(),
      config: { baseUrl: "https://rostr.test", apiKey: "test-key" },
      localAnswer: answerMasterChatLocally("quota", snapshot()),
      fetchImpl,
    });
    expect(answer.runtime).toBe("rostr");
    expect(answer.answer).toContain("88%");

    const failing = vi.fn(async () => new Response("no", { status: 503 })) as unknown as typeof fetch;
    const fallback = await executeMasterChat({
      question: "Which harness has the most quota left today?",
      snapshot: snapshot(),
      config: { baseUrl: "https://rostr.test", apiKey: "test-key" },
      localAnswer: answerMasterChatLocally("Which harness has the most quota left today?", snapshot()),
      fetchImpl: failing,
    });
    expect(fallback.runtime).toBe("local-fallback");
    expect(fallback.answer).toContain("Cursor");
  });

  it("calls the Rostr classify endpoint and ignores an unknown slug", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ category: "gtm", confidence: 0.91, reason: "Sales language.", tags: ["pipeline"] }), { status: 200 })) as unknown as typeof fetch;
    const result = await rostrClassify({ baseUrl: "https://rostr.test", apiKey: "test-key" }, "pipeline demo", [{ slug: "gtm", name: "GTM" }, { slug: "engineering", name: "Engineering" }], fetchImpl);
    expect(result).toMatchObject({ slug: "gtm", source: "rostr", confidence: 91 });
    const unknown = vi.fn(async () => new Response(JSON.stringify({ category: "not-a-category", confidence: 0.2 }), { status: 200 })) as unknown as typeof fetch;
    expect(await rostrClassify({ baseUrl: "https://rostr.test", apiKey: "k" }, "text", [{ slug: "gtm", name: "GTM" }], unknown)).toBeNull();
  });
});
