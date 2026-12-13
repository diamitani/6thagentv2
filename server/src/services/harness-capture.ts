import { and, desc, eq, gte, ilike, inArray, lte, or, sql } from "drizzle-orm";
import {
  agentTaskSessions,
  agents,
  costEvents,
  harnessCaptureCategories,
  harnessCaptureConversations,
  harnessCaptureMessages,
  harnessCaptureSources,
  harnessCaptureThreadMessages,
  harnessCaptureThreads,
  harnessCaptureUsageSnapshots,
  heartbeatRuns,
  type Db,
} from "@paperclipai/db";
import {
  DEFAULT_HARNESS_CATEGORIES,
  DEFAULT_ROSTR_API_URL,
  HARNESS_ADAPTERS,
  buildCategoryBreakdown,
  classifyWithHeuristics,
  composioConfigFromEnv,
  composioSync,
  conversationFromHarnessRun,
  answerMasterChatLocally,
  executeMasterChat,
  harnessLabel,
  mergeConversationBatch,
  mergeUsageCards,
  parseConsumerExport,
  resolveClassification,
  rostrClassify,
  rostrConfigFromEnv,
  rostrSync,
  searchTextFor,
  slugifyCategoryName,
  usageCardsFromAgentBudgets,
  usageCardsFromConnectionUsage,
  usageCardsFromQuota,
  type HarnessCaptureCategoryView,
  type HarnessCaptureConversationView,
  type HarnessCaptureDashboard,
  type HarnessCaptureSourceView,
  type HarnessCaptureSyncResult,
  type HarnessClassification,
  type HarnessMasterChatScope,
  type HarnessMasterChatSnapshot,
  type HarnessSyncSource,
  type HarnessUsageCard,
  type NormalizedHarnessConversation,
} from "@paperclipai/shared";
import { badRequest, notFound } from "../errors.js";

type CategoryRow = typeof harnessCaptureCategories.$inferSelect;
type ConversationRow = typeof harnessCaptureConversations.$inferSelect;

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function like(value: string): string {
  return `%${value.replace(/[%_\\]/g, "").slice(0, 200)}%`;
}

export function harnessCaptureService(db: Db, env: Record<string, string | undefined> = process.env) {
  async function ensureCategories(companyId: string): Promise<CategoryRow[]> {
    await db.insert(harnessCaptureCategories).values(DEFAULT_HARNESS_CATEGORIES.map((category) => ({
      companyId,
      slug: category.slug,
      name: category.name,
      description: category.description,
      isDefault: true,
    }))).onConflictDoNothing({
      target: [harnessCaptureCategories.companyId, harnessCaptureCategories.slug],
    });
    return db.select().from(harnessCaptureCategories).where(eq(harnessCaptureCategories.companyId, companyId));
  }

  async function upsertSource(companyId: string, input: {
    kind: string;
    externalKey: string;
    adapterType?: string | null;
    provider?: string | null;
    label: string;
    status: string;
    lastError?: string | null;
    configJson?: Record<string, unknown>;
  }) {
    const now = new Date();
    const [row] = await db.insert(harnessCaptureSources).values({
      companyId,
      kind: input.kind,
      externalKey: input.externalKey,
      adapterType: input.adapterType ?? null,
      provider: input.provider ?? null,
      label: input.label,
      status: input.status,
      lastSyncedAt: now,
      lastError: input.lastError ?? null,
      configJson: input.configJson ?? {},
    }).onConflictDoUpdate({
      target: [harnessCaptureSources.companyId, harnessCaptureSources.externalKey],
      set: {
        label: input.label,
        status: input.status,
        adapterType: input.adapterType ?? null,
        provider: input.provider ?? null,
        lastSyncedAt: now,
        lastError: input.lastError ?? null,
        configJson: input.configJson ?? {},
        updatedAt: now,
      },
    }).returning();
    return row!;
  }

  async function classifyText(companyId: string, text: string, categories: CategoryRow[]): Promise<HarnessClassification> {
    const allowed = categories.map((category) => ({ slug: category.slug, name: category.name }));
    const config = rostrConfigFromEnv(env);
    if (!config) return classifyWithHeuristics(text, allowed.map((category) => category.slug));
    try {
      const remote = await rostrClassify(config, text, allowed);
      return resolveClassification(text, remote, allowed.map((category) => category.slug));
    } catch {
      return classifyWithHeuristics(text, allowed.map((category) => category.slug));
    }
  }

  async function saveConversations(companyId: string, sourceId: string | null, incoming: NormalizedHarnessConversation[], options: { classify: boolean; limitRemote: number }) {
    const categories = await ensureCategories(companyId);
    const bySlug = new Map(categories.map((category) => [category.slug, category]));
    const merged = mergeConversationBatch(incoming);
    let imported = 0;
    let updated = 0;
    let remoteBudget = options.limitRemote;
    for (const conversation of merged) {
      const [existing] = await db.select().from(harnessCaptureConversations).where(and(
        eq(harnessCaptureConversations.companyId, companyId),
        eq(harnessCaptureConversations.harness, conversation.harness),
        eq(harnessCaptureConversations.externalId, conversation.externalId),
      ));
      let classification: HarnessClassification | null = null;
      if (options.classify && !existing?.categoryOverride) {
        const text = `${conversation.title}\n${conversation.messages.map((message) => message.content).join("\n")}`.slice(0, 8000);
        if (rostrConfigFromEnv(env) && remoteBudget > 0) {
          remoteBudget -= 1;
          classification = await classifyText(companyId, text, categories);
        } else {
          classification = classifyWithHeuristics(text, categories.map((category) => category.slug));
        }
      }
      const category = classification ? bySlug.get(classification.slug) ?? bySlug.get("uncategorized") ?? null : null;
      const now = new Date();
      const values = {
        companyId,
        sourceId,
        externalId: conversation.externalId,
        harness: conversation.harness,
        title: conversation.title,
        model: conversation.model,
        startedAt: conversation.startedAt ? new Date(conversation.startedAt) : null,
        activityAt: conversation.activityAt ? new Date(conversation.activityAt) : now,
        inputTokens: conversation.inputTokens,
        outputTokens: conversation.outputTokens,
        costCents: conversation.costCents,
        costEstimated: conversation.costEstimated,
        searchText: searchTextFor(conversation),
        metadata: conversation.metadata,
        updatedAt: now,
        ...(classification && category ? {
          categoryId: category.id,
          categoryConfidence: classification.confidence,
          categoryReason: classification.reason,
          categorySource: classification.source,
          tags: classification.tags,
        } : {}),
      };
      const [saved] = existing
        ? await db.update(harnessCaptureConversations).set(values).where(eq(harnessCaptureConversations.id, existing.id)).returning()
        : await db.insert(harnessCaptureConversations).values(values).returning();
      if (!saved) continue;
      if (existing) updated += 1;
      else imported += 1;
      await db.delete(harnessCaptureMessages).where(eq(harnessCaptureMessages.conversationId, saved.id));
      if (conversation.messages.length > 0) {
        await db.insert(harnessCaptureMessages).values(conversation.messages.map((message, ordinal) => ({
          companyId,
          conversationId: saved.id,
          role: message.role,
          content: message.content,
          ordinal,
          createdAt: message.createdAt ? new Date(message.createdAt) : now,
        })));
      }
    }
    return { imported, updated };
  }

  async function saveUsage(companyId: string, cards: HarnessUsageCard[]) {
    for (const item of cards) {
      const checkedAt = new Date(item.checkedAt);
      await db.insert(harnessCaptureUsageSnapshots).values({
        companyId,
        harness: item.harness,
        provider: item.provider,
        label: item.label,
        remaining: item.remaining,
        limitValue: item.limit,
        used: item.used,
        unit: item.unit,
        remainingPercent: item.remainingPercent,
        resetsAt: item.resetsAt ? new Date(item.resetsAt) : null,
        costCents: item.costCents,
        status: item.status,
        source: item.source,
        detail: item.detail,
        checkedAt,
      }).onConflictDoUpdate({
        target: [
          harnessCaptureUsageSnapshots.companyId,
          harnessCaptureUsageSnapshots.harness,
          harnessCaptureUsageSnapshots.provider,
          harnessCaptureUsageSnapshots.label,
        ],
        set: {
          remaining: item.remaining,
          limitValue: item.limit,
          used: item.used,
          unit: item.unit,
          remainingPercent: item.remainingPercent,
          resetsAt: item.resetsAt ? new Date(item.resetsAt) : null,
          costCents: item.costCents,
          status: item.status,
          source: item.source,
          detail: item.detail,
          checkedAt,
          updatedAt: new Date(),
        },
      });
    }
  }

  function sourceView(row: typeof harnessCaptureSources.$inferSelect): HarnessCaptureSourceView {
    return {
      id: row.id,
      kind: row.kind,
      externalKey: row.externalKey,
      adapterType: row.adapterType,
      provider: row.provider,
      label: row.label,
      status: row.status,
      lastSyncedAt: iso(row.lastSyncedAt),
      lastError: row.lastError,
    };
  }

  function conversationView(row: ConversationRow, categories: CategoryRow[]): HarnessCaptureConversationView {
    const category = categories.find((item) => item.id === row.categoryId) ?? null;
    return {
      id: row.id,
      harness: row.harness,
      harnessLabel: harnessLabel(row.harness),
      title: row.title,
      model: row.model,
      startedAt: iso(row.startedAt),
      activityAt: row.activityAt.toISOString(),
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      costCents: row.costCents,
      costEstimated: row.costEstimated,
      categoryId: row.categoryId,
      categorySlug: category?.slug ?? null,
      categoryName: category?.name ?? null,
      categoryConfidence: row.categoryConfidence,
      categoryReason: row.categoryReason,
      categorySource: row.categorySource,
      categoryOverride: row.categoryOverride,
      tags: row.tags ?? [],
      metadata: row.metadata ?? {},
    };
  }

  function categoryView(row: CategoryRow): HarnessCaptureCategoryView {
    return { id: row.id, slug: row.slug, name: row.name, description: row.description, isDefault: row.isDefault };
  }

  async function usageCards(companyId: string): Promise<HarnessUsageCard[]> {
    const [snapshots, costs, agentRows] = await Promise.all([
      db.select().from(harnessCaptureUsageSnapshots).where(eq(harnessCaptureUsageSnapshots.companyId, companyId)),
      db.select({
        provider: costEvents.provider,
        costCents: sql<number>`coalesce(sum(${costEvents.costCents}), 0)::int`,
      }).from(costEvents).where(eq(costEvents.companyId, companyId)).groupBy(costEvents.provider),
      db.select({
        adapterType: agents.adapterType,
        name: agents.name,
        budgetMonthlyCents: agents.budgetMonthlyCents,
        spentMonthlyCents: agents.spentMonthlyCents,
      }).from(agents).where(eq(agents.companyId, companyId)),
    ]);
    const stored = snapshots.map((row) => ({
      id: row.id,
      harness: row.harness,
      harnessLabel: harnessLabel(row.harness),
      provider: row.provider,
      label: row.label,
      remaining: row.remaining,
      limit: row.limitValue,
      used: row.used,
      unit: row.unit,
      remainingPercent: row.remainingPercent,
      resetsAt: iso(row.resetsAt),
      costCents: row.costCents,
      status: row.status as HarnessUsageCard["status"],
      source: row.source,
      detail: row.detail,
      checkedAt: row.checkedAt.toISOString(),
    }));
    const base = stored.length > 0 ? stored : usageCardsFromAgentBudgets(agentRows, new Date().toISOString());
    return mergeUsageCards(base, costs.map((row) => ({ provider: row.provider, costCents: Number(row.costCents) || 0 })));
  }

  async function dashboard(companyId: string): Promise<HarnessCaptureDashboard> {
    const categories = await ensureCategories(companyId);
    const [sources, conversations, usage] = await Promise.all([
      db.select().from(harnessCaptureSources).where(eq(harnessCaptureSources.companyId, companyId)).orderBy(desc(harnessCaptureSources.updatedAt)),
      db.select().from(harnessCaptureConversations).where(eq(harnessCaptureConversations.companyId, companyId)).orderBy(desc(harnessCaptureConversations.activityAt)).limit(2000),
      usageCards(companyId),
    ]);
    const views = conversations.map((row) => conversationView(row, categories));
    return {
      adapters: HARNESS_ADAPTERS.map((entry) => ({ type: entry.type, label: entry.label, provider: entry.provider })),
      sources: sources.map(sourceView),
      usage,
      categories: categories.map(categoryView),
      breakdown: buildCategoryBreakdown(views.map((item) => ({
        categorySlug: item.categorySlug ?? "uncategorized",
        categoryName: item.categoryName ?? "Uncategorized",
        tokens: item.inputTokens + item.outputTokens,
        costCents: item.costCents,
        activityAt: item.activityAt,
      })), categories.map(categoryView)),
      conversations: views.slice(0, 40),
      connections: {
        rostr: { configured: Boolean(rostrConfigFromEnv(env)), baseUrl: (env.ROSTR_API_URL?.trim() || DEFAULT_ROSTR_API_URL) },
        composio: { configured: Boolean(env.COMPOSIO_API_KEY?.trim()) },
      },
    };
  }

  async function listConversations(companyId: string, query: {
    q?: string;
    harness?: string;
    categoryId?: string;
    from?: Date;
    to?: Date;
    limit: number;
  }) {
    const categories = await ensureCategories(companyId);
    const filters = [eq(harnessCaptureConversations.companyId, companyId)];
    if (query.harness) filters.push(eq(harnessCaptureConversations.harness, query.harness));
    if (query.categoryId) filters.push(eq(harnessCaptureConversations.categoryId, query.categoryId));
    if (query.from) filters.push(gte(harnessCaptureConversations.activityAt, query.from));
    if (query.to) filters.push(lte(harnessCaptureConversations.activityAt, query.to));
    if (query.q) {
      const pattern = like(query.q);
      filters.push(or(ilike(harnessCaptureConversations.title, pattern), ilike(harnessCaptureConversations.searchText, pattern))!);
    }
    const rows = await db.select().from(harnessCaptureConversations).where(and(...filters)).orderBy(desc(harnessCaptureConversations.activityAt)).limit(query.limit);
    return rows.map((row) => conversationView(row, categories));
  }

  async function getConversation(companyId: string, conversationId: string) {
    const categories = await ensureCategories(companyId);
    const [row] = await db.select().from(harnessCaptureConversations).where(and(
      eq(harnessCaptureConversations.companyId, companyId),
      eq(harnessCaptureConversations.id, conversationId),
    ));
    if (!row) throw notFound("Conversation not found");
    const messages = await db.select().from(harnessCaptureMessages).where(eq(harnessCaptureMessages.conversationId, row.id)).orderBy(harnessCaptureMessages.ordinal);
    return {
      ...conversationView(row, categories),
      messages: messages.map((message) => ({ role: message.role, content: message.content, createdAt: message.createdAt.toISOString() })),
    };
  }

  async function setCategory(companyId: string, conversationId: string, input: { categoryId?: string; categorySlug?: string }) {
    const categories = await ensureCategories(companyId);
    const category = categories.find((item) => item.id === input.categoryId || item.slug === input.categorySlug);
    if (!category) throw notFound("Category not found");
    const [row] = await db.update(harnessCaptureConversations).set({
      categoryId: category.id,
      categoryConfidence: 100,
      categoryReason: "Set by a person.",
      categorySource: "manual",
      categoryOverride: true,
      updatedAt: new Date(),
    }).where(and(
      eq(harnessCaptureConversations.companyId, companyId),
      eq(harnessCaptureConversations.id, conversationId),
    )).returning();
    if (!row) throw notFound("Conversation not found");
    return conversationView(row, categories);
  }

  async function createCategory(companyId: string, input: { name: string; description?: string }) {
    const categories = await ensureCategories(companyId);
    let slug = slugifyCategoryName(input.name);
    if (categories.some((category) => category.slug === slug)) slug = `${slug}-${categories.length + 1}`.slice(0, 60);
    const [row] = await db.insert(harnessCaptureCategories).values({
      companyId,
      slug,
      name: input.name.trim(),
      description: input.description ?? null,
      isDefault: false,
    }).returning();
    return categoryView(row!);
  }

  async function ingest(companyId: string, conversations: NormalizedHarnessConversation[], sourceKey: string, label: string) {
    const source = await upsertSource(companyId, { kind: "ingest", externalKey: sourceKey, label, status: "ok" });
    return saveConversations(companyId, source.id, conversations, { classify: true, limitRemote: 25 });
  }

  async function importExport(companyId: string, filename: string, content: string) {
    const conversations = parseConsumerExport(filename, content);
    if (conversations.length === 0) throw badRequest("No conversations found in that export");
    const source = await upsertSource(companyId, {
      kind: "import",
      externalKey: `import:${filename}`,
      label: filename,
      status: "ok",
      configJson: { filename, conversations: conversations.length },
    });
    const result = await saveConversations(companyId, source.id, conversations, { classify: true, limitRemote: 25 });
    return { ...result, parsed: conversations.length };
  }

  async function recategorize(companyId: string, input: { conversationIds?: string[]; force?: boolean }) {
    const categories = await ensureCategories(companyId);
    const filters = [eq(harnessCaptureConversations.companyId, companyId)];
    if (input.conversationIds?.length) filters.push(inArray(harnessCaptureConversations.id, input.conversationIds));
    const rows = await db.select().from(harnessCaptureConversations).where(and(...filters)).limit(500);
    let updated = 0;
    let remoteBudget = 25;
    for (const row of rows) {
      if (row.categoryOverride && !input.force) continue;
      const messages = await db.select().from(harnessCaptureMessages).where(eq(harnessCaptureMessages.conversationId, row.id)).limit(20);
      const text = `${row.title}\n${messages.map((message) => message.content).join("\n")}`.slice(0, 8000);
      const classification = rostrConfigFromEnv(env) && remoteBudget > 0
        ? (remoteBudget -= 1, await classifyText(companyId, text, categories))
        : classifyWithHeuristics(text, categories.map((category) => category.slug));
      const category = categories.find((item) => item.slug === classification.slug) ?? categories.find((item) => item.slug === "uncategorized");
      await db.update(harnessCaptureConversations).set({
        categoryId: category?.id ?? null,
        categoryConfidence: classification.confidence,
        categoryReason: classification.reason,
        categorySource: classification.source,
        categoryOverride: false,
        tags: classification.tags,
        updatedAt: new Date(),
      }).where(eq(harnessCaptureConversations.id, row.id));
      updated += 1;
    }
    return { updated };
  }

  async function sync(companyId: string, userId: string | null, requested?: HarnessSyncSource[]): Promise<HarnessCaptureSyncResult> {
    const wanted = new Set(requested ?? ["local", "provider", "rostr", "composio"]);
    const errors: Array<{ source: string; message: string }> = [];
    let imported = 0;
    let updated = 0;
    const add = (result: { imported: number; updated: number }) => {
      imported += result.imported;
      updated += result.updated;
    };

    if (wanted.has("local")) {
      try {
        const runs = await db.select({
          run: heartbeatRuns,
          agent: agents,
        }).from(heartbeatRuns).innerJoin(agents, eq(agents.id, heartbeatRuns.agentId)).where(eq(heartbeatRuns.companyId, companyId)).orderBy(desc(heartbeatRuns.createdAt)).limit(150);
        const sessions = await db.select().from(agentTaskSessions).where(eq(agentTaskSessions.companyId, companyId)).limit(100);
        const conversations = [
          ...runs.map(({ run, agent }) => conversationFromHarnessRun({
            runId: run.id,
            adapterType: agent.adapterType,
            agentName: agent.name,
            status: run.status,
            triggerDetail: run.triggerDetail,
            error: run.error,
            stdoutExcerpt: run.stdoutExcerpt,
            stderrExcerpt: run.stderrExcerpt,
            usageJson: run.usageJson,
            createdAt: iso(run.createdAt),
          })),
          ...sessions.filter((session) => !session.lastRunId).map((session) => ({
            externalId: `session:${session.id}`,
            harness: session.adapterType,
            title: session.taskKey,
            model: null,
            startedAt: iso(session.createdAt),
            activityAt: iso(session.updatedAt),
            inputTokens: 0,
            outputTokens: 0,
            costCents: 0,
            costEstimated: false,
            messages: [{ role: "system" as const, content: `Task session ${session.taskKey} is ${session.goalStatus ?? "open"}.`, createdAt: iso(session.updatedAt) }],
            metadata: { origin: "agent_task_session" },
          })),
        ];
        const source = await upsertSource(companyId, { kind: "adapter", externalKey: "local-harnesses", label: "Local harness runs", status: "ok" });
        add(await saveConversations(companyId, source.id, conversations, { classify: true, limitRemote: 15 }));
        const agentRows = await db.select({
          adapterType: agents.adapterType,
          name: agents.name,
          budgetMonthlyCents: agents.budgetMonthlyCents,
          spentMonthlyCents: agents.spentMonthlyCents,
        }).from(agents).where(eq(agents.companyId, companyId));
        await saveUsage(companyId, usageCardsFromAgentBudgets(agentRows, new Date().toISOString()));
      } catch (error) {
        errors.push({ source: "local", message: error instanceof Error ? error.message : "Local sync failed" });
        await upsertSource(companyId, { kind: "adapter", externalKey: "local-harnesses", label: "Local harness runs", status: "error", lastError: errors.at(-1)?.message });
      }
    }

    if (wanted.has("provider")) {
      try {
        const { fetchAllQuotaWindows } = await import("./quota-windows.js");
        const { aiConnectionService } = await import("./ai-connections.js");
        const connections = aiConnectionService(db);
        const quota = await fetchAllQuotaWindows();
        const cards = usageCardsFromQuota(quota, new Date().toISOString());
        if (userId) {
          const accounts = await connections.list(companyId, userId);
          for (const account of accounts.filter((item) => item.usageProbeSupported && item.status === "connected")) {
            try {
              cards.push(...usageCardsFromConnectionUsage(await connections.probeUsage(companyId, userId, account.id, account.grantId)));
            } catch (error) {
              errors.push({ source: account.provider, message: error instanceof Error ? error.message : "Usage probe failed" });
            }
          }
        }
        await saveUsage(companyId, cards);
        await upsertSource(companyId, {
          kind: "provider",
          externalKey: "provider-quota",
          label: "Provider quota",
          status: cards.some((item) => item.status === "error") ? "error" : "ok",
          lastError: cards.find((item) => item.status === "error")?.detail ?? null,
        });
      } catch (error) {
        errors.push({ source: "provider", message: error instanceof Error ? error.message : "Provider sync failed" });
      }
    }

    if (wanted.has("rostr")) {
      const config = rostrConfigFromEnv(env);
      if (!config) {
        await upsertSource(companyId, { kind: "rostr", externalKey: "rostr", label: "Rostr", status: "needs_key", lastError: "Set ROSTR_API_KEY to sync Rostr runs." });
      } else {
        try {
          const synced = await rostrSync(config);
          const source = await upsertSource(companyId, { kind: "rostr", externalKey: "rostr", label: "Rostr", status: "ok" });
          add(await saveConversations(companyId, source.id, synced.conversations, { classify: true, limitRemote: 10 }));
          await saveUsage(companyId, synced.usage);
        } catch (error) {
          const message = error instanceof Error ? error.message : "Rostr sync failed";
          errors.push({ source: "rostr", message });
          await upsertSource(companyId, { kind: "rostr", externalKey: "rostr", label: "Rostr", status: "error", lastError: message });
        }
      }
    }

    if (wanted.has("composio")) {
      const config = composioConfigFromEnv(env, companyId);
      if (!config) {
        await upsertSource(companyId, { kind: "composio", externalKey: "composio", label: "Composio", status: "needs_key", lastError: "Set COMPOSIO_API_KEY to sync connected toolkits." });
      } else {
        try {
          const synced = await composioSync(config);
          for (const account of synced.accounts) {
            await upsertSource(companyId, {
              kind: "composio",
              externalKey: `composio:${account.toolkit}`,
              provider: account.toolkit,
              label: account.toolkit,
              status: account.status.toUpperCase() === "ACTIVE" ? "ok" : "unavailable",
              configJson: { toolkit: account.toolkit, connectionStatus: account.status },
            });
          }
          if (synced.accounts.length === 0) {
            await upsertSource(companyId, { kind: "composio", externalKey: "composio", label: "Composio", status: "ok", lastError: "No connected accounts for this user." });
          }
          const source = await upsertSource(companyId, { kind: "composio", externalKey: "composio", label: "Composio", status: "ok" });
          add(await saveConversations(companyId, source.id, synced.conversations, { classify: true, limitRemote: 10 }));
          await saveUsage(companyId, synced.usage);
        } catch (error) {
          const message = error instanceof Error ? error.message : "Composio sync failed";
          errors.push({ source: "composio", message });
          await upsertSource(companyId, { kind: "composio", externalKey: "composio", label: "Composio", status: "error", lastError: message });
        }
      }
    }

    return { imported, updated, errors };
  }

  async function listThreads(companyId: string) {
    return db.select().from(harnessCaptureThreads).where(eq(harnessCaptureThreads.companyId, companyId)).orderBy(desc(harnessCaptureThreads.updatedAt)).limit(50);
  }

  async function getThread(companyId: string, threadId: string) {
    const [thread] = await db.select().from(harnessCaptureThreads).where(and(eq(harnessCaptureThreads.companyId, companyId), eq(harnessCaptureThreads.id, threadId)));
    if (!thread) throw notFound("Master Chat thread not found");
    const messages = await db.select().from(harnessCaptureThreadMessages).where(eq(harnessCaptureThreadMessages.threadId, thread.id)).orderBy(harnessCaptureThreadMessages.createdAt);
    return { ...thread, messages };
  }

  async function createThread(companyId: string, input: { title?: string; scope?: HarnessMasterChatScope }) {
    const [thread] = await db.insert(harnessCaptureThreads).values({
      companyId,
      title: input.title?.trim() || "Master Chat",
      scopeJson: { ...(input.scope ?? {}) },
      runtime: rostrConfigFromEnv(env) ? "rostr" : "local",
    }).returning();
    return thread!;
  }

  async function snapshotFor(companyId: string, scope: HarnessMasterChatScope): Promise<HarnessMasterChatSnapshot> {
    const categories = await ensureCategories(companyId);
    const filters = [eq(harnessCaptureConversations.companyId, companyId)];
    if (scope.conversationIds?.length) filters.push(inArray(harnessCaptureConversations.id, scope.conversationIds));
    if (scope.categoryIds?.length) filters.push(inArray(harnessCaptureConversations.categoryId, scope.categoryIds));
    if (scope.harnesses?.length) filters.push(inArray(harnessCaptureConversations.harness, scope.harnesses));
    const rows = await db.select().from(harnessCaptureConversations).where(and(...filters)).orderBy(desc(harnessCaptureConversations.activityAt)).limit(40);
    return {
      now: new Date().toISOString(),
      usage: await usageCards(companyId),
      conversations: rows.map((row) => {
        const category = categories.find((item) => item.id === row.categoryId);
        return {
          id: row.id,
          title: row.title,
          harness: row.harness,
          categorySlug: category?.slug ?? null,
          categoryName: category?.name ?? null,
          excerpt: row.searchText.slice(0, 280),
          activityAt: row.activityAt.toISOString(),
          tokens: row.inputTokens + row.outputTokens,
          costCents: row.costCents,
        };
      }),
    };
  }

  async function postThreadMessage(companyId: string, threadId: string, content: string) {
    const thread = await getThread(companyId, threadId);
    const now = new Date();
    await db.insert(harnessCaptureThreadMessages).values({ companyId, threadId, role: "user", content, createdAt: now });
    const scope = (thread.scopeJson ?? {}) as HarnessMasterChatScope;
    const snapshot = await snapshotFor(companyId, scope);
    const localAnswer = answerMasterChatLocally(content, snapshot);
    const answer = await executeMasterChat({
      question: content,
      snapshot,
      config: rostrConfigFromEnv(env),
      localAnswer,
    });
    const [assistant] = await db.insert(harnessCaptureThreadMessages).values({
      companyId,
      threadId,
      role: "assistant",
      content: answer.answer,
      runtime: answer.runtime,
      createdAt: new Date(),
    }).returning();
    await db.update(harnessCaptureThreads).set({
      runtime: answer.runtime,
      title: thread.title === "Master Chat" ? content.slice(0, 80) : thread.title,
      updatedAt: new Date(),
    }).where(eq(harnessCaptureThreads.id, threadId));
    return { runtime: answer.runtime, message: assistant, error: answer.error ?? null };
  }

  return {
    dashboard,
    listConversations,
    getConversation,
    setCategory,
    createCategory,
    ingest,
    importExport,
    recategorize,
    sync,
    listThreads,
    getThread,
    createThread,
    postThreadMessage,
    ensureCategories,
  };
}
