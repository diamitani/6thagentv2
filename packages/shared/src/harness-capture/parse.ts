import { estimateCostCents } from "./usage.js";
import { providerForHarness } from "./catalog.js";
import type { HarnessCaptureMessage, HarnessMessageRole, NormalizedHarnessConversation } from "./types.js";

const MESSAGE_CAP = 400;
const CONTENT_CAP = 12_000;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function whole(value: unknown): number {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
  if (!Number.isFinite(number) || number < 0) return 0;
  return Math.min(Math.round(number), Number.MAX_SAFE_INTEGER);
}

export function isoTimestamp(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const milliseconds = value < 10_000_000_000 ? value * 1000 : value;
    const date = new Date(milliseconds);
    return Number.isFinite(date.getTime()) ? date.toISOString() : null;
  }
  if (typeof value === "string" && value.trim()) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toISOString() : null;
  }
  return null;
}

function clip(value: string): string {
  const trimmed = value.replace(/\u0000/g, "").trim();
  return trimmed.length > CONTENT_CAP ? `${trimmed.slice(0, CONTENT_CAP)}…` : trimmed;
}

function textContent(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(textContent).filter(Boolean).join("\n");
  const object = record(value);
  if (!object) return "";
  if ("parts" in object) return textContent(object.parts);
  if (typeof object.text === "string") return object.text;
  if ("content" in object) return textContent(object.content);
  if (typeof object.value === "string") return object.value;
  return "";
}

export function normalizeRole(value: unknown): HarnessMessageRole {
  const raw = String(value ?? "").toLowerCase();
  if (raw === "user" || raw === "human") return "user";
  if (["assistant", "ai", "model", "grok", "claude", "cursor", "bot"].includes(raw)) return "assistant";
  if (raw === "tool" || raw === "function") return "tool";
  return "system";
}

function message(role: unknown, content: unknown, createdAt: unknown): HarnessCaptureMessage | null {
  const text = clip(textContent(content));
  if (!text) return null;
  return { role: normalizeRole(role), content: text, createdAt: isoTimestamp(createdAt) };
}

function messagesFromUnknown(value: unknown): HarnessCaptureMessage[] {
  if (!Array.isArray(value)) return [];
  const messages: HarnessCaptureMessage[] = [];
  for (const entry of value) {
    const object = record(entry);
    if (!object) continue;
    const author = record(object.author);
    const next = message(
      object.role ?? object.sender ?? object.author_role ?? author?.role,
      object.content ?? object.text ?? object.message ?? object.parts,
      object.createdAt ?? object.created_at ?? object.create_time ?? object.timestamp,
    );
    if (next) messages.push(next);
    if (messages.length >= MESSAGE_CAP) break;
  }
  return messages;
}

function chatgptMessages(mapping: unknown): HarnessCaptureMessage[] {
  const object = record(mapping);
  if (!object) return [];
  const messages: Array<HarnessCaptureMessage & { order: number }> = [];
  let index = 0;
  for (const node of Object.values(object)) {
    const item = record(node);
    const payload = record(item?.message);
    if (!payload) continue;
    const author = record(payload.author);
    const next = message(author?.role, record(payload.content)?.parts ?? payload.content, payload.create_time);
    if (!next || next.role === "system") continue;
    messages.push({ ...next, order: whole(payload.create_time) || index });
    index += 1;
  }
  return messages.sort((left, right) => left.order - right.order).slice(0, MESSAGE_CAP).map(({ order: _order, ...item }) => item);
}

function tokenPair(value: Record<string, unknown>): { inputTokens: number; outputTokens: number } {
  const usage = record(value.usage) ?? record(value.usage_json) ?? value;
  return {
    inputTokens: whole(usage.inputTokens ?? usage.input_tokens ?? usage.prompt_tokens ?? usage.uncached_input_tokens),
    outputTokens: whole(usage.outputTokens ?? usage.output_tokens ?? usage.completion_tokens),
  };
}

function conversationFromRecord(value: Record<string, unknown>, harness: string, index: number): NormalizedHarnessConversation | null {
  const mappingMessages = chatgptMessages(value.mapping);
  const outputMessages = Array.isArray(value.output) ? messagesFromUnknown(value.output) : [];
  const directMessages = messagesFromUnknown(value.messages ?? value.chat_messages ?? value.items);
  const messages = mappingMessages.length > 0 ? mappingMessages : directMessages.length > 0 ? directMessages : outputMessages;
  const title = clip(textContent(value.title ?? value.name ?? value.summary) || messages.find((item) => item.role === "user")?.content || "Untitled conversation").slice(0, 240);
  const tokens = tokenPair(value);
  const explicitCost = whole(value.costCents ?? value.cost_cents);
  const provider = providerForHarness(harness);
  const costEstimated = explicitCost === 0 && tokens.inputTokens + tokens.outputTokens > 0;
  const startedAt = isoTimestamp(value.startedAt ?? value.started_at ?? value.created_at ?? value.create_time ?? value.created);
  const activityAt = isoTimestamp(value.activityAt ?? value.updated_at ?? value.update_time ?? value.updated) ?? startedAt;
  if (!title && messages.length === 0 && tokens.inputTokens + tokens.outputTokens === 0) return null;
  const externalId = clip(textContent(value.externalId ?? value.id ?? value.uuid ?? value.conversation_id) || `${harness}:${startedAt ?? index}:${title}`).slice(0, 500);
  return {
    externalId,
    harness,
    title: title || "Untitled conversation",
    model: textContent(value.model) ? clip(textContent(value.model)).slice(0, 200) : null,
    startedAt,
    activityAt,
    inputTokens: tokens.inputTokens,
    outputTokens: tokens.outputTokens,
    costCents: costEstimated ? estimateCostCents(provider, tokens.inputTokens, tokens.outputTokens) : explicitCost,
    costEstimated,
    messages,
    metadata: { origin: harness },
  };
}

function conversationArray(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.map(record).filter((item): item is Record<string, unknown> => item !== null);
  const object = record(value);
  if (!object) return [];
  for (const key of ["conversations", "items", "chats", "data", "threads", "results"]) {
    if (Array.isArray(object[key])) return conversationArray(object[key]);
  }
  return [object];
}

function looksLikeUsageRow(value: Record<string, unknown>): boolean {
  const tokens = tokenPair(value);
  const hasTokens = tokens.inputTokens + tokens.outputTokens > 0;
  const hasConversation = value.mapping != null || value.messages != null || value.chat_messages != null || value.output != null || value.title != null || value.name != null;
  return hasTokens && !hasConversation;
}

export function parseMarkdownTranscript(raw: string, harness = "markdown_import"): NormalizedHarnessConversation[] {
  const chunks = raw.split(/\n(?=#\s+)/).map((chunk) => chunk.trim()).filter(Boolean);
  const blocks = chunks.length > 0 ? chunks : [raw.trim()];
  const conversations: NormalizedHarnessConversation[] = [];
  blocks.forEach((block, index) => {
    const lines = block.split(/\r?\n/);
    let title = "Imported transcript";
    const messages: HarnessCaptureMessage[] = [];
    let current: HarnessCaptureMessage | null = null;
    for (const line of lines) {
      const heading = line.match(/^#\s+(.+)$/);
      if (heading && messages.length === 0 && !current) {
        title = clip(heading[1] ?? title).slice(0, 240);
        continue;
      }
      const roleLine = line.match(/^(?:\*\*)?(user|human|assistant|grok|cursor|claude|system|tool)(?:\*\*)?:\s*(.*)$/i);
      if (roleLine) {
        if (current) messages.push(current);
        current = { role: normalizeRole(roleLine[1]), content: clip(roleLine[2] ?? ""), createdAt: null };
        continue;
      }
      if (current) current.content = clip(`${current.content}\n${line}`);
    }
    if (current?.content.trim()) messages.push({ ...current, content: clip(current.content) });
    const kept = messages.filter((item) => item.content.trim()).slice(0, MESSAGE_CAP);
    if (kept.length === 0 && title === "Imported transcript") return;
    conversations.push({
      externalId: `markdown:${index}:${title}`.slice(0, 500),
      harness,
      title,
      model: null,
      startedAt: null,
      activityAt: null,
      inputTokens: 0,
      outputTokens: 0,
      costCents: 0,
      costEstimated: false,
      messages: kept,
      metadata: { origin: "markdown" },
    });
  });
  return conversations;
}

export function parseConsumerExport(filename: string, raw: string): NormalizedHarnessConversation[] {
  const name = filename.toLowerCase();
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const markdownName = name.endsWith(".md") || name.endsWith(".markdown");
  if (markdownName || (!trimmed.startsWith("{") && !trimmed.startsWith("["))) {
    return parseMarkdownTranscript(trimmed, name.includes("cursor") ? "cursor" : name.includes("grok") ? "grok_local" : "markdown_import");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return parseMarkdownTranscript(trimmed);
  }
  const harness = name.includes("claude") ? "claude_export" : name.includes("grok") ? "grok_local" : name.includes("cursor") ? "cursor" : "chatgpt_export";
  const rows = conversationArray(parsed);
  const conversations: NormalizedHarnessConversation[] = [];
  rows.forEach((row, index) => {
    if (looksLikeUsageRow(row)) return;
    const conversation = conversationFromRecord(row, detectHarness(row, harness), index);
    if (conversation && (conversation.messages.length > 0 || conversation.title !== "Untitled conversation")) conversations.push(conversation);
  });
  return mergeConversationBatch(conversations);
}

function detectHarness(row: Record<string, unknown>, fallback: string): string {
  if (row.mapping) return "chatgpt_export";
  if (row.chat_messages) return "claude_export";
  if (typeof row.harness === "string" && row.harness.trim()) return row.harness.trim().slice(0, 120);
  return fallback;
}

export function mergeConversationBatch(items: NormalizedHarnessConversation[]): NormalizedHarnessConversation[] {
  const byKey = new Map<string, NormalizedHarnessConversation>();
  for (const item of items) {
    const key = `${item.harness}\u0000${item.externalId}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...item, messages: item.messages.slice(0, MESSAGE_CAP), metadata: { ...item.metadata } });
      continue;
    }
    const messages = [...existing.messages, ...item.messages].slice(0, MESSAGE_CAP);
    byKey.set(key, {
      ...existing,
      title: item.title || existing.title,
      model: item.model ?? existing.model,
      startedAt: existing.startedAt ?? item.startedAt,
      activityAt: item.activityAt ?? existing.activityAt,
      inputTokens: existing.inputTokens + item.inputTokens,
      outputTokens: existing.outputTokens + item.outputTokens,
      costCents: existing.costCents + item.costCents,
      costEstimated: existing.costEstimated || item.costEstimated,
      messages,
      metadata: { ...existing.metadata, ...item.metadata },
    });
  }
  return [...byKey.values()];
}

export function conversationFromHarnessRun(input: {
  runId: string;
  adapterType: string;
  agentName: string;
  status: string;
  triggerDetail: string | null;
  error: string | null;
  stdoutExcerpt: string | null;
  stderrExcerpt: string | null;
  usageJson: Record<string, unknown> | null;
  createdAt: string | null;
}): NormalizedHarnessConversation {
  const usage = input.usageJson ?? {};
  const tokens = tokenPair(usage);
  const explicitCost = whole(usage.costCents ?? usage.cost_cents);
  const provider = providerForHarness(input.adapterType);
  const costEstimated = explicitCost === 0 && tokens.inputTokens + tokens.outputTokens > 0;
  const messages: HarnessCaptureMessage[] = [];
  if (input.triggerDetail) messages.push({ role: "user", content: clip(input.triggerDetail), createdAt: input.createdAt });
  if (input.stdoutExcerpt) messages.push({ role: "assistant", content: clip(input.stdoutExcerpt), createdAt: input.createdAt });
  if (input.stderrExcerpt || input.error) {
    messages.push({ role: "system", content: clip([input.error, input.stderrExcerpt].filter(Boolean).join("\n")), createdAt: input.createdAt });
  }
  return {
    externalId: `run:${input.runId}`,
    harness: input.adapterType || "process",
    title: clip(input.triggerDetail || `${input.agentName} ${input.status}`).slice(0, 240) || input.agentName,
    model: textContent(usage.model) ? clip(textContent(usage.model)).slice(0, 200) : null,
    startedAt: input.createdAt,
    activityAt: input.createdAt,
    inputTokens: tokens.inputTokens,
    outputTokens: tokens.outputTokens,
    costCents: costEstimated ? estimateCostCents(provider, tokens.inputTokens, tokens.outputTokens) : explicitCost,
    costEstimated,
    messages,
    metadata: { agentName: input.agentName, status: input.status, origin: "heartbeat_run" },
  };
}

export function searchTextFor(conversation: Pick<NormalizedHarnessConversation, "title" | "messages">): string {
  return [conversation.title, ...conversation.messages.map((item) => item.content)].join("\n").slice(0, 8000);
}

export function capturePayloadConversations(harness: string, payload: unknown): NormalizedHarnessConversation[] {
  return conversationArray(payload)
    .filter((row) => !looksLikeUsageRow(row))
    .map((row, index) => conversationFromRecord(row, harness, index))
    .filter((item): item is NormalizedHarnessConversation => item !== null && item.messages.length > 0);
}
