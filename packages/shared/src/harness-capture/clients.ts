import { DEFAULT_ROSTR_API_URL, harnessForProvider, harnessLabel, providerForHarness } from "./catalog.js";
import { classificationFromRostrPayload } from "./classify.js";
import { buildMasterChatContext } from "./master-chat.js";
import { capturePayloadConversations } from "./parse.js";
import type { HarnessClassification, HarnessMasterChatAnswer, HarnessMasterChatSnapshot, HarnessUsageCard, NormalizedHarnessConversation } from "./types.js";

export class HarnessCaptureClientError extends Error {
  constructor(message: string, readonly status: number | null) {
    super(message);
    this.name = "HarnessCaptureClientError";
  }
}

export interface RostrClientConfig {
  baseUrl: string;
  apiKey: string;
}

export interface ComposioClientConfig {
  apiKey: string;
  userId: string;
}

export function rostrConfigFromEnv(env: Record<string, string | undefined>): RostrClientConfig | null {
  const apiKey = env.ROSTR_API_KEY?.trim();
  if (!apiKey) return null;
  const baseUrl = (env.ROSTR_API_URL?.trim() || DEFAULT_ROSTR_API_URL).replace(/\/$/, "");
  return { baseUrl, apiKey };
}

export function composioConfigFromEnv(env: Record<string, string | undefined>, companyId: string): ComposioClientConfig | null {
  const apiKey = env.COMPOSIO_API_KEY?.trim();
  if (!apiKey) return null;
  return { apiKey, userId: env.COMPOSIO_USER_ID?.trim() || `paperclip_${companyId}` };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function textFromRostrJson(value: unknown): string {
  if (typeof value === "string") return value;
  const object = asRecord(value);
  if (!object) return "";
  for (const key of ["text", "output", "answer", "content", "delta", "message"]) {
    if (typeof object[key] === "string" && object[key]) return object[key] as string;
  }
  if (Array.isArray(object.choices)) {
    return object.choices.map((choice) => {
      const item = asRecord(choice);
      const delta = asRecord(item?.delta);
      if (typeof delta?.content === "string") return delta.content;
      const message = asRecord(item?.message);
      return typeof message?.content === "string" ? message.content : "";
    }).join("");
  }
  return "";
}

export function parseSseText(raw: string): string {
  let text = "";
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      text += textFromRostrJson(JSON.parse(data));
    } catch {
      text += data;
    }
  }
  return text.trim();
}

export function textFromRostrBody(raw: string, contentType: string | null): string {
  if (contentType?.includes("text/event-stream") || raw.trimStart().startsWith("data:")) return parseSseText(raw);
  try {
    return textFromRostrJson(JSON.parse(raw)).trim() || raw.trim();
  } catch {
    return raw.trim();
  }
}

async function readBody(response: Response): Promise<{ raw: string; json: unknown }> {
  const raw = await response.text();
  try {
    return { raw, json: raw ? JSON.parse(raw) : null };
  } catch {
    return { raw, json: raw };
  }
}

async function rostrFetch(config: RostrClientConfig, path: string, init: RequestInit, fetchImpl: typeof fetch): Promise<{ raw: string; json: unknown; contentType: string | null }> {
  const response = await fetchImpl(`${config.baseUrl}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${config.apiKey}`,
      accept: "application/json, text/event-stream",
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
    redirect: "error",
    signal: init.signal ?? AbortSignal.timeout(20000),
  });
  const body = await readBody(response);
  if (!response.ok) throw new HarnessCaptureClientError(`Rostr request failed (${response.status})`, response.status);
  return { ...body, contentType: response.headers.get("content-type") };
}

export async function rostrClassify(config: RostrClientConfig, text: string, categories: Array<{ slug: string; name: string }>, fetchImpl: typeof fetch = fetch): Promise<HarnessClassification | null> {
  const result = await rostrFetch(config, "/api/v1/npao/classify", {
    method: "POST",
    body: JSON.stringify({ text: text.slice(0, 8000), categories }),
  }, fetchImpl);
  return classificationFromRostrPayload(result.json, categories.map((category) => category.slug));
}

function arrayOf(value: unknown, keys: string[]): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.map(asRecord).filter((item): item is Record<string, unknown> => item !== null);
  const object = asRecord(value);
  if (!object) return [];
  for (const key of keys) {
    if (Array.isArray(object[key])) return arrayOf(object[key], keys);
  }
  return [];
}

export async function rostrSync(config: RostrClientConfig, fetchImpl: typeof fetch = fetch): Promise<{
  conversations: NormalizedHarnessConversation[];
  usage: HarnessUsageCard[];
}> {
  const checkedAt = new Date().toISOString();
  const projects = await rostrFetch(config, "/api/v1/projects", { method: "GET" }, fetchImpl);
  const projectRows = arrayOf(projects.json, ["projects", "items", "data"]);
  const runIds = projectRows.flatMap((project) => arrayOf(project.runs ?? project.recent_runs, ["runs", "items"]).map((run) => String(run.id ?? "")).filter(Boolean)).slice(0, 10);
  const conversations: NormalizedHarnessConversation[] = [];
  for (const runId of runIds) {
    const run = await rostrFetch(config, `/api/v1/runs/${encodeURIComponent(runId)}`, { method: "GET" }, fetchImpl);
    conversations.push(...capturePayloadConversations("rostr", run.json).map((item) => ({ ...item, harness: "rostr", externalId: item.externalId || `rostr:${runId}` })));
  }
  let usage: HarnessUsageCard[] = [];
  try {
    const usageBody = await rostrFetch(config, "/api/v1/usage", { method: "GET" }, fetchImpl);
    usage = usageCardsFromLoose(usageBody.json, "rostr", checkedAt);
  } catch (error) {
    if (!(error instanceof HarnessCaptureClientError)) throw error;
  }
  return { conversations, usage };
}

function whole(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  if (!Number.isFinite(number) || number < 0) return null;
  return Math.min(Math.round(number), Number.MAX_SAFE_INTEGER);
}

export function usageCardsFromLoose(payload: unknown, source: string, checkedAt: string): HarnessUsageCard[] {
  return arrayOf(payload, ["items", "usage", "windows", "data"]).map((item, index) => {
    const provider = String(item.provider ?? source);
    const harness = String(item.harness ?? harnessForProvider(provider));
    const usedPercent = whole(item.usedPercent ?? item.used_percent);
    const remainingPercent = whole(item.remainingPercent ?? item.remaining_percent) ?? (usedPercent == null ? null : Math.max(0, 100 - usedPercent));
    return {
      id: `${source}:${harness}:${String(item.label ?? index)}`,
      harness,
      harnessLabel: harnessLabel(harness),
      provider,
      label: String(item.label ?? "Usage"),
      remaining: whole(item.remaining),
      limit: whole(item.limit),
      used: whole(item.used),
      unit: typeof item.unit === "string" ? item.unit : null,
      remainingPercent,
      resetsAt: typeof item.resetsAt === "string" ? item.resetsAt : typeof item.resets_at === "string" ? item.resets_at : null,
      costCents: whole(item.costCents ?? item.cost_cents) ?? 0,
      status: "ok",
      source,
      detail: typeof item.detail === "string" ? item.detail : null,
      checkedAt,
    } satisfies HarnessUsageCard;
  });
}

export async function executeMasterChat(input: {
  question: string;
  snapshot: HarnessMasterChatSnapshot;
  config: RostrClientConfig | null;
  localAnswer: HarnessMasterChatAnswer;
  fetchImpl?: typeof fetch;
}): Promise<HarnessMasterChatAnswer> {
  if (!input.config) return input.localAnswer;
  const fetchImpl = input.fetchImpl ?? fetch;
  try {
    const context = buildMasterChatContext(input.question, input.snapshot);
    let assembled = context;
    try {
      const assembledBody = await rostrFetch(input.config, "/api/v1/context/assemble", {
        method: "POST",
        body: JSON.stringify({ query: input.question, context, items: input.snapshot.conversations.slice(0, 20) }),
      }, fetchImpl);
      const assembledText = textFromRostrJson(assembledBody.json);
      if (assembledText) assembled = assembledText;
    } catch (error) {
      if (!(error instanceof HarnessCaptureClientError)) throw error;
    }
    const run = await rostrFetch(input.config, "/api/v1/run", {
      method: "POST",
      body: JSON.stringify({ input: input.question, stream: true, context: assembled, metadata: { source: "paperclip-harness-capture" } }),
    }, fetchImpl);
    const answer = textFromRostrBody(run.raw, run.contentType);
    if (!answer) throw new HarnessCaptureClientError("Rostr returned an empty answer", 502);
    return { runtime: "rostr", answer };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Rostr request failed";
    return { runtime: "local-fallback", answer: `${input.localAnswer.answer}\n\nRostr was unavailable (${message}). This answer used the local capture store.`, error: message };
  }
}

const COMPOSIO_BASE = "https://backend.composio.dev/api/v3";
const READ_TOOL = /(LIST|GET|SEARCH|FETCH|RETRIEVE)/i;
const TOPIC_TOOL = /(CONVERSATION|MESSAGE|THREAD|USAGE|COMPLETION|RESPONSE|TOKEN)/i;
const RISKY_TOOL = /(SEND|CREATE|UPDATE|DELETE|REMOVE|PATCH|WRITE|INSERT|CHARGE|PAY|PUBLISH)/i;

async function composioFetch(config: ComposioClientConfig, path: string, init: RequestInit, fetchImpl: typeof fetch): Promise<unknown> {
  const response = await fetchImpl(`${COMPOSIO_BASE}${path}`, {
    ...init,
    headers: {
      "x-api-key": config.apiKey,
      accept: "application/json",
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  const body = await readBody(response);
  if (!response.ok) throw new HarnessCaptureClientError(`Composio request failed (${response.status})`, response.status);
  return body.json;
}

export async function composioSync(config: ComposioClientConfig, fetchImpl: typeof fetch = fetch): Promise<{
  accounts: Array<{ toolkit: string; status: string }>;
  conversations: NormalizedHarnessConversation[];
  usage: HarnessUsageCard[];
}> {
  const listed = await composioFetch(config, `/connected_accounts?user_ids=${encodeURIComponent(config.userId)}&limit=100`, { method: "GET" }, fetchImpl);
  const accounts = arrayOf(listed, ["items", "data"]).map((item) => {
    const toolkit = asRecord(item.toolkit);
    return { toolkit: String(toolkit?.slug ?? item.toolkit_slug ?? item.toolkit ?? "").toLowerCase(), status: String(item.status ?? "UNKNOWN") };
  }).filter((item) => item.toolkit);
  const conversations: NormalizedHarnessConversation[] = [];
  const usage: HarnessUsageCard[] = [];
  const checkedAt = new Date().toISOString();
  for (const account of accounts.filter((item) => item.status.toUpperCase() === "ACTIVE").slice(0, 8)) {
    let tools: Array<{ slug: string }> = [];
    try {
      const toolBody = await composioFetch(config, `/tools?toolkit_slug=${encodeURIComponent(account.toolkit)}&limit=40`, { method: "GET" }, fetchImpl);
      tools = arrayOf(toolBody, ["items", "data"]).map((item) => ({ slug: String(item.slug ?? item.name ?? "") })).filter((item) => item.slug);
    } catch (error) {
      if (!(error instanceof HarnessCaptureClientError)) throw error;
      continue;
    }
    const readable = tools.filter((tool) => READ_TOOL.test(tool.slug) && TOPIC_TOOL.test(tool.slug) && !RISKY_TOOL.test(tool.slug)).slice(0, 2);
    for (const tool of readable) {
      try {
        const result = await composioFetch(config, `/tools/execute/${encodeURIComponent(tool.slug)}`, {
          method: "POST",
          body: JSON.stringify({ user_id: config.userId, arguments: { limit: 20 }, version: "latest" }),
        }, fetchImpl);
        const harness = account.toolkit || "composio";
        conversations.push(...capturePayloadConversations(harness, result).map((item) => ({ ...item, metadata: { ...item.metadata, composioToolkit: account.toolkit, composioTool: tool.slug } })));
        usage.push(...usageCardsFromLoose(result, `composio:${account.toolkit}`, checkedAt).map((item) => ({ ...item, provider: providerForHarness(harness) })));
      } catch (error) {
        if (!(error instanceof HarnessCaptureClientError)) throw error;
      }
    }
  }
  return { accounts, conversations, usage };
}
