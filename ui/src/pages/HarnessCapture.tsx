import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@/lib/router";
import { useCompany } from "../context/CompanyContext";
import { useBreadcrumbs } from "../context/BreadcrumbContext";
import { harnessCaptureApi } from "../api/harnessCapture";
import { queryKeys } from "../lib/queryKeys";
import { QuotaRing } from "../components/harness-capture/QuotaRing";
import type { HarnessCaptureConversationView, HarnessMasterChatScope } from "@paperclipai/shared";

type Tab = "overview" | "conversations" | "sources" | "chat";

function resetLabel(value: string | null): string {
  if (!value) return "No reset time";
  const delta = new Date(value).getTime() - Date.now();
  if (!Number.isFinite(delta)) return "No reset time";
  if (delta <= 0) return "Reset due";
  const hours = Math.floor(delta / 3_600_000);
  const minutes = Math.floor((delta % 3_600_000) / 60_000);
  return hours > 0 ? `Resets in ${hours}h ${minutes}m` : `Resets in ${minutes}m`;
}

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function HarnessCapturePage() {
  const { selectedCompany, selectedCompanyId } = useCompany();
  const { setBreadcrumbs } = useBreadcrumbs();
  const queryClient = useQueryClient();
  const companyId = selectedCompanyId ?? "";
  const [tab, setTab] = useState<Tab>("overview");
  const [q, setQ] = useState("");
  const [harness, setHarness] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [draft, setDraft] = useState("Which harness has the most quota left today?");
  const [categoryName, setCategoryName] = useState("");

  useEffect(() => {
    setBreadcrumbs([{ label: "Harness Capture" }]);
  }, [setBreadcrumbs]);

  const dashboard = useQuery({
    queryKey: queryKeys.harnessCapture.dashboard(companyId),
    queryFn: () => harnessCaptureApi.dashboard(companyId),
    enabled: Boolean(companyId),
  });
  const filterKey = `${q}|${harness}|${categoryId}`;
  const conversations = useQuery({
    queryKey: queryKeys.harnessCapture.conversations(companyId, filterKey),
    queryFn: () => harnessCaptureApi.conversations(companyId, { q, harness, categoryId, limit: 80 }),
    enabled: Boolean(companyId) && tab === "conversations",
  });
  const detail = useQuery({
    queryKey: queryKeys.harnessCapture.conversation(companyId, selectedId ?? ""),
    queryFn: () => harnessCaptureApi.conversation(companyId, selectedId!),
    enabled: Boolean(companyId && selectedId),
  });
  const threads = useQuery({
    queryKey: queryKeys.harnessCapture.threads(companyId),
    queryFn: () => harnessCaptureApi.threads(companyId),
    enabled: Boolean(companyId) && tab === "chat",
  });
  const thread = useQuery({
    queryKey: queryKeys.harnessCapture.thread(companyId, threadId ?? ""),
    queryFn: () => harnessCaptureApi.thread(companyId, threadId!),
    enabled: Boolean(companyId && threadId),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["harness-capture", companyId] });
  };
  const sync = useMutation({ mutationFn: () => harnessCaptureApi.sync(companyId), onSuccess: refresh });
  const recategorize = useMutation({ mutationFn: () => harnessCaptureApi.recategorize(companyId, false), onSuccess: refresh });
  const setCategory = useMutation({
    mutationFn: (input: { conversationId: string; categoryId: string }) => harnessCaptureApi.setCategory(companyId, input.conversationId, input.categoryId),
    onSuccess: refresh,
  });
  const createCategory = useMutation({
    mutationFn: () => harnessCaptureApi.createCategory(companyId, categoryName),
    onSuccess: async () => {
      setCategoryName("");
      await refresh();
    },
  });
  const importFile = useMutation({
    mutationFn: (file: { filename: string; content: string }) => harnessCaptureApi.importExport(companyId, file.filename, file.content),
    onSuccess: refresh,
  });
  const ask = useMutation({
    mutationFn: async (content: string) => {
      const scope: HarnessMasterChatScope = {
        ...(categoryId ? { categoryIds: [categoryId] } : {}),
        ...(harness ? { harnesses: [harness] } : {}),
        ...(selectedId ? { conversationIds: [selectedId] } : {}),
      };
      const id = threadId ?? (await harnessCaptureApi.createThread(companyId, scope)).id;
      const result = await harnessCaptureApi.ask(companyId, id, content);
      return { id, result };
    },
    onSuccess: async (data) => {
      setThreadId(data.id);
      await queryClient.invalidateQueries({ queryKey: queryKeys.harnessCapture.threads(companyId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.harnessCapture.thread(companyId, data.id) });
    },
  });

  const usage = dashboard.data?.usage ?? [];
  const health = useMemo(() => {
    const errors = dashboard.data?.sources.filter((source) => source.status === "error").length ?? 0;
    return errors === 0 ? "Sync healthy" : `${errors} source${errors === 1 ? "" : "s"} need attention`;
  }, [dashboard.data]);

  if (!companyId) {
    return <div className="harness-stage harness-mesh rounded-2xl p-8"><p>Select a company to open Harness Capture.</p></div>;
  }

  return (
    <div className="harness-stage harness-mesh min-h-full rounded-2xl">
      <div className="flex flex-col gap-6 p-6">
        <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <p className="harness-kicker text-xs font-medium">Harness Capture</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">{selectedCompany?.name ?? "Company"} library</h1>
            <p className="harness-muted mt-2 max-w-2xl text-sm">{health}. Quota, categories, and transcripts for every connected harness.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/landing" className="harness-ghost rounded-full px-4 py-2 text-sm">Product tour</Link>
            <button type="button" className="harness-solid rounded-full px-4 py-2 text-sm font-medium" onClick={() => sync.mutate()} disabled={sync.isPending}>
              {sync.isPending ? "Syncing…" : "Sync now"}
            </button>
          </div>
        </header>

        <div className="flex flex-wrap gap-2">
          {(["overview", "conversations", "sources", "chat"] as const).map((item) => (
            <button key={item} type="button" className="harness-chip rounded-full px-3 py-1.5 text-sm capitalize" data-active={tab === item} onClick={() => setTab(item)}>
              {item === "chat" ? "Master Chat" : item}
            </button>
          ))}
        </div>

        {dashboard.isLoading ? <div className="harness-glass h-40 animate-pulse rounded-2xl" /> : null}
        {dashboard.isError ? <p className="text-sm">The dashboard could not load. Check that you can read this company, then try again.</p> : null}

        {tab === "overview" && dashboard.data ? (
          <div className="grid gap-4 xl:grid-cols-5">
            <section className="grid gap-3 sm:grid-cols-2 xl:col-span-3">
              {usage.length === 0 ? (
                <div className="harness-glass rounded-2xl p-6 sm:col-span-2">
                  <h2 className="text-lg font-semibold">No quota snapshots yet</h2>
                  <p className="harness-muted mt-2 text-sm">Sync to read provider windows, agent budgets, Rostr usage, and Composio accounts.</p>
                </div>
              ) : usage.slice(0, 6).map((card) => (
                <article key={card.id} className="harness-glass rounded-2xl p-4">
                  <QuotaRing percent={card.remainingPercent} label={card.harnessLabel} detail={card.label} />
                  <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
                    <div><dt className="harness-faint">Status</dt><dd className="capitalize">{card.status}</dd></div>
                    <div><dt className="harness-faint">Spend</dt><dd>{money(card.costCents)}{card.unit === "cents" ? "" : ""}</dd></div>
                    <div className="col-span-2"><dt className="harness-faint">Reset</dt><dd>{resetLabel(card.resetsAt)}</dd></div>
                  </dl>
                </article>
              ))}
            </section>
            <section className="harness-glass rounded-2xl p-5 xl:col-span-2">
              <h2 className="text-lg font-semibold">By category</h2>
              <ul className="mt-4 space-y-3">
                {dashboard.data.breakdown.filter((item) => item.count > 0 || item.slug !== "uncategorized").map((item) => {
                  const category = dashboard.data?.categories.find((entry) => entry.slug === item.slug);
                  return (
                    <li key={item.slug}>
                      <button
                        type="button"
                        className="w-full text-left"
                        onClick={() => {
                          if (category) setCategoryId(category.id);
                          setTab("conversations");
                        }}
                      >
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <span>{item.name}</span>
                          <span className="harness-faint tabular-nums">{item.count} · {item.share}%</span>
                        </div>
                        <div className="harness-meter mt-2"><span style={{ width: `${Math.max(item.share, item.count > 0 ? 4 : 0)}%` }} /></div>
                        <p className="harness-faint mt-1 text-xs">{item.tokenShare}% of tokens · {money(item.costCents)} · {item.recentActivityAt ? new Date(item.recentActivityAt).toLocaleDateString() : "No recent activity"}</p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        ) : null}

        {tab === "conversations" ? (
          <div className="grid gap-4 lg:grid-cols-5">
            <section className="space-y-3 lg:col-span-2">
              <div className="flex flex-wrap gap-2">
                <input className="harness-input min-w-40 flex-1 px-3 py-2 text-sm" value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search transcripts" aria-label="Search transcripts" />
                <select className="harness-input px-3 py-2 text-sm" value={harness} onChange={(event) => setHarness(event.target.value)} aria-label="Filter by harness">
                  <option value="">All harnesses</option>
                  {dashboard.data?.adapters.map((adapter) => <option key={adapter.type} value={adapter.type}>{adapter.label}</option>)}
                </select>
                <select className="harness-input px-3 py-2 text-sm" value={categoryId} onChange={(event) => setCategoryId(event.target.value)} aria-label="Filter by category">
                  <option value="">All categories</option>
                  {dashboard.data?.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
              </div>
              {conversations.isLoading ? <div className="harness-glass h-24 animate-pulse rounded-2xl" /> : null}
              {!conversations.isLoading && (conversations.data ?? []).length === 0 ? <p className="harness-muted text-sm">No conversations match. Sync local runs or import an export.</p> : null}
              <ul className="space-y-2">
                {(conversations.data ?? []).map((conversation) => (
                  <li key={conversation.id}>
                    <ConversationRow conversation={conversation} active={conversation.id === selectedId} onSelect={() => setSelectedId(conversation.id)} />
                  </li>
                ))}
              </ul>
            </section>
            <section className="harness-glass rounded-2xl p-5 lg:col-span-3">
              {!selectedId ? <p className="harness-muted text-sm">Select a conversation to read the transcript and change its category.</p> : null}
              {detail.data ? (
                <div className="space-y-4">
                  <div>
                    <p className="harness-faint text-xs">{detail.data.harnessLabel} · {detail.data.model ?? "Model unknown"} · {detail.data.categorySource} · {detail.data.categoryConfidence}%</p>
                    <h2 className="mt-1 text-2xl font-semibold tracking-tight">{detail.data.title}</h2>
                    <p className="harness-muted mt-2 text-sm">{detail.data.categoryReason}</p>
                    <p className="harness-faint mt-2 text-xs">{detail.data.inputTokens + detail.data.outputTokens} tokens · {money(detail.data.costCents)}{detail.data.costEstimated ? " estimated" : ""}</p>
                  </div>
                  <label className="block text-sm">
                    <span className="harness-faint">Category</span>
                    <select
                      className="harness-input mt-1 w-full px-3 py-2"
                      value={detail.data.categoryId ?? ""}
                      onChange={(event) => setCategory.mutate({ conversationId: detail.data!.id, categoryId: event.target.value })}
                    >
                      {dashboard.data?.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                    </select>
                  </label>
                  <div className="max-h-96 space-y-3 overflow-auto pr-1">
                    {detail.data.messages.map((message, index) => (
                      <article key={`${message.role}-${index}`} className="harness-transcript p-3">
                        <p className="harness-faint text-xs capitalize">{message.role}</p>
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{message.content}</p>
                      </article>
                    ))}
                    {detail.data.messages.length === 0 ? <p className="harness-muted text-sm">This capture has metadata only.</p> : null}
                  </div>
                </div>
              ) : null}
            </section>
          </div>
        ) : null}

        {tab === "sources" && dashboard.data ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="harness-glass space-y-3 rounded-2xl p-5">
              <h2 className="text-lg font-semibold">Connections</h2>
              <p className="text-sm">Rostr {dashboard.data.connections.rostr.configured ? `configured at ${dashboard.data.connections.rostr.baseUrl}` : "needs ROSTR_API_KEY"}.</p>
              <p className="text-sm">Composio {dashboard.data.connections.composio.configured ? "key configured" : "needs COMPOSIO_API_KEY"}.</p>
              <ul className="space-y-2">
                {dashboard.data.sources.length === 0 ? <li className="harness-muted text-sm">No sources synced yet.</li> : null}
                {dashboard.data.sources.map((source) => (
                  <li key={source.id} className="harness-transcript flex items-start justify-between gap-3 p-3 text-sm">
                    <span>
                      <span className="block font-medium">{source.label}</span>
                      <span className="harness-faint text-xs">{source.kind} · {source.lastSyncedAt ? new Date(source.lastSyncedAt).toLocaleString() : "Never synced"}</span>
                      {source.lastError ? <span className="mt-1 block text-xs">{source.lastError}</span> : null}
                    </span>
                    <span className="harness-chip rounded-full px-2 py-1 text-xs capitalize">{source.status.replaceAll("_", " ")}</span>
                  </li>
                ))}
              </ul>
              <button type="button" className="harness-ghost rounded-full px-4 py-2 text-sm" onClick={() => recategorize.mutate()} disabled={recategorize.isPending}>
                {recategorize.isPending ? "Categorizing…" : "Re-categorize"}
              </button>
            </section>
            <section className="harness-glass space-y-4 rounded-2xl p-5">
              <h2 className="text-lg font-semibold">Import a consumer export</h2>
              <p className="harness-muted text-sm">Upload ChatGPT conversations.json, a Claude.ai JSON export, or a Grok or Cursor JSON or Markdown transcript.</p>
              <input
                className="text-sm"
                type="file"
                accept=".json,.md,.markdown,application/json,text/markdown"
                aria-label="Consumer chat export"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  importFile.mutate({ filename: file.name, content: await file.text() });
                }}
              />
              {importFile.isError ? <p className="text-sm">That file did not contain a conversation export.</p> : null}
              {importFile.data ? <p className="text-sm">Imported {importFile.data.parsed} conversations.</p> : null}
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (categoryName.trim()) createCategory.mutate();
                }}
              >
                <input className="harness-input flex-1 px-3 py-2 text-sm" value={categoryName} onChange={(event) => setCategoryName(event.target.value)} placeholder="Custom category name" aria-label="Custom category name" />
                <button type="submit" className="harness-solid rounded-full px-4 py-2 text-sm">Add</button>
              </form>
            </section>
          </div>
        ) : null}

        {tab === "chat" ? (
          <section className="grid gap-4 lg:grid-cols-5">
            <aside className="space-y-2 lg:col-span-2">
              <p className="harness-muted text-sm">Scope follows the conversation filters. Runtime is Rostr when configured, otherwise local.</p>
              <ul className="space-y-2">
                {(threads.data ?? []).map((item) => (
                  <li key={item.id}>
                    <button type="button" className="harness-chip w-full rounded-2xl px-3 py-2 text-left text-sm" data-active={item.id === threadId} onClick={() => setThreadId(item.id)}>
                      <span className="block font-medium">{item.title}</span>
                      <span className="harness-faint text-xs capitalize">{item.runtime}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </aside>
            <div className="harness-glass flex min-h-96 flex-col rounded-2xl p-4 lg:col-span-3">
              <div className="flex-1 space-y-3 overflow-auto">
                {(thread.data?.messages ?? []).map((message) => (
                  <article key={message.id} className="harness-transcript p-3">
                    <p className="harness-faint text-xs capitalize">{message.role}{message.runtime ? ` · ${message.runtime}` : ""}</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{message.content}</p>
                  </article>
                ))}
                {threadId && thread.data?.messages.length === 0 ? <p className="harness-muted text-sm">This thread is empty.</p> : null}
                {!threadId ? <p className="harness-muted text-sm">Ask a question to open a persisted Master Chat thread.</p> : null}
              </div>
              <form
                className="mt-4 flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!draft.trim() || ask.isPending) return;
                  const content = draft.trim();
                  ask.mutate(content, { onSuccess: () => setDraft("") });
                }}
              >
                <input className="harness-input flex-1 px-3 py-2 text-sm" value={draft} onChange={(event) => setDraft(event.target.value)} aria-label="Message Master Chat" />
                <button type="submit" className="harness-solid rounded-full px-4 py-2 text-sm" disabled={ask.isPending}>{ask.isPending ? "Thinking…" : "Ask"}</button>
              </form>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function ConversationRow({ conversation, active, onSelect }: { conversation: HarnessCaptureConversationView; active: boolean; onSelect: () => void }) {
  return (
    <button type="button" className="harness-chip w-full rounded-2xl p-3 text-left" data-active={active} onClick={onSelect}>
      <span className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium">{conversation.title}</span>
        <span className="harness-faint shrink-0 text-xs">{conversation.harnessLabel}</span>
      </span>
      <span className="harness-faint mt-1 block text-xs">{conversation.categoryName ?? "Uncategorized"} · {new Date(conversation.activityAt).toLocaleDateString()}</span>
    </button>
  );
}
