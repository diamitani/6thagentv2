import type { AdapterExecutionContext, AdapterExecutionResult } from "@paperclipai/adapter-utils";
import {
  DEFAULT_PAPERCLIP_AGENT_PROMPT_TEMPLATE,
  asNumber,
  asString,
  joinPromptSections,
  parseObject,
  renderTemplate,
  selectPaperclipPromptSections,
} from "@paperclipai/adapter-utils/server-utils";
import {
  normalizeWorkspaceId,
  palFetch,
  readPalManifest,
  syncPalManifest,
  syncPalSkills,
  type PalChatResult,
  type PalClientOptions,
  type PalRunDetail,
} from "./client.js";
import { collectPalSkills } from "./skills.js";

export function readSecret(env: unknown, key: string): string {
  const entry = parseObject(env)[key];
  if (typeof entry === "string") return entry;
  if (entry && typeof entry === "object" && !Array.isArray(entry)) {
    const rec = entry as Record<string, unknown>;
    if (typeof rec.value === "string") return rec.value;
  }
  return "";
}

function emit(ctx: AdapterExecutionContext, event: Record<string, unknown>) {
  return ctx.onLog("stdout", `${JSON.stringify(event)}\n`);
}

function fail(errorCode: string, errorMessage: string, extra: Partial<AdapterExecutionResult> = {}): AdapterExecutionResult {
  return { exitCode: 1, signal: null, timedOut: false, errorCode, errorMessage, ...extra };
}

export async function execute(ctx: AdapterExecutionContext): Promise<AdapterExecutionResult> {
  const { config, agent, runtime, context, runId } = ctx;
  const agentUrl = asString(config.agentUrl, "").trim();
  const secret = readSecret(config.env, "PAL_AGENT_SHARED_SECRET");
  if (!agentUrl) return fail("pal_config_missing", "agentUrl is required for the pal_cloudflare adapter.");
  if (!secret) return fail("pal_config_missing", "env.PAL_AGENT_SHARED_SECRET is required (the worker's AGENT_SHARED_SECRET).");

  let workspaceId: string;
  try {
    workspaceId = normalizeWorkspaceId(asString(config.workspaceId, "").trim() || agent.companyId);
  } catch (e) {
    return fail("pal_config_invalid", (e as Error).message);
  }

  const timeoutSec = asNumber(config.timeoutSec, 300);
  const timeout = AbortSignal.timeout(Math.max(10, timeoutSec) * 1000);
  const signal = ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout;
  const client: PalClientOptions = { agentUrl, secret, workspaceId, actor: `paperclip:${agent.id}`, signal };
  const previous = parseObject(runtime.sessionParams);

  // PAL manifest sync (instructions + skills) when the compiled manifest changed.
  let manifestHash = asString(previous.manifestHash, "");
  const manifestPath = asString(config.palManifestPath, "").trim();
  if (manifestPath) {
    try {
      const bundle = await readPalManifest(manifestPath);
      if (bundle.hash !== manifestHash) {
        const synced = await syncPalManifest(client, bundle);
        manifestHash = bundle.hash;
        await emit(ctx, { type: "pal.manifest_synced", hash: bundle.hash, ...synced });
      }
    } catch (e) {
      return fail("pal_manifest_sync_failed", (e as Error).message);
    }
  }

  // Company skills assigned to this agent (incl. the default pal-agent-setup backend skill) -> runtime skills.
  let skillsHash = asString(previous.skillsHash, "");
  try {
    const collected = await collectPalSkills(config);
    if (collected.skills.length && collected.hash !== skillsHash) {
      const accepted = await syncPalSkills(client, collected.skills);
      if (accepted === collected.skills.length) skillsHash = collected.hash;
      await emit(ctx, { type: "pal.skills_synced", hash: collected.hash, delivered: accepted, total: collected.skills.length, skipped: collected.skipped });
    }
  } catch (e) {
    // Skill delivery is best-effort: a failed push must not block the run.
    await emit(ctx, { type: "pal.skills_sync_failed", message: (e as Error).message });
  }

  // Prompt: Paperclip wake/task context + the heartbeat template.
  const templateData = { agentId: agent.id, companyId: agent.companyId, runId, company: { id: agent.companyId }, agent, run: { id: runId, source: "on_demand" }, context };
  const { taskContextNote, wakePrompt } = selectPaperclipPromptSections(context, { resumedSession: Boolean(previous.lastRunId), includeCommunicationGuidance: false });
  const prompt = joinPromptSections([wakePrompt, taskContextNote, renderTemplate(asString(config.promptTemplate, DEFAULT_PAPERCLIP_AGENT_PROMPT_TEMPLATE), templateData).trim()]);

  ctx.onDispatch?.();
  await emit(ctx, { type: "pal.run_started", workspaceId, promptChars: prompt.length });

  let chat: { status: number; body: PalChatResult };
  try {
    chat = await palFetch<PalChatResult>(client, "/chat", { method: "POST", body: JSON.stringify({ message: prompt, trigger: `paperclip:${runId}` }) });
  } catch (e) {
    const timedOut = timeout.aborted;
    return { ...fail(timedOut ? "pal_timeout" : "pal_unreachable", (e as Error).message), timedOut };
  }
  if (chat.status === 401) return fail("pal_unauthorized", "The PAL runtime rejected the shared secret.");
  const result = chat.body;
  if (!result || typeof result !== "object" || !("runId" in result)) return fail("pal_bad_response", `Unexpected response (${chat.status}).`);

  // Trace → transcript + usage.
  let detail: PalRunDetail | null = null;
  try {
    const r = await palFetch<PalRunDetail>(client, `/runs/${encodeURIComponent(result.runId)}`);
    if (r.status === 200) detail = r.body;
  } catch { /* trace is best-effort */ }
  for (const step of detail?.steps ?? []) await emit(ctx, { type: "pal.step", kind: step.kind, name: step.name, input: step.input, output: step.output });
  await emit(ctx, { type: "pal.result", status: result.status, mode: result.mode, text: result.text, error: result.error ?? null, pendingApprovals: result.pendingApprovals });

  const run = detail?.run ?? {};
  const inputTokens = Number(run.input_tokens ?? 0) || 0;
  const outputTokens = Number(run.output_tokens ?? 0) || 0;
  const costCents = Number(run.cost_cents ?? 0) || 0;
  const sessionParams = { workspaceId, manifestHash: manifestHash || null, skillsHash: skillsHash || null, lastRunId: result.runId };
  const common: Partial<AdapterExecutionResult> = {
    usage: { inputTokens, outputTokens },
    usageBasis: "per_run",
    provider: "pal-cloudflare",
    biller: result.mode === "byok" ? "customer-byok" : result.mode === "credits" ? "prepaid-credits" : null,
    billingType: result.mode === "credits" ? "credits" : result.mode === "byok" ? "api" : "unknown",
    model: typeof run.model === "string" ? run.model : null,
    costUsd: result.mode === "credits" ? costCents / 100 : 0,
    sessionParams,
    sessionDisplayId: `${workspaceId}/${result.runId.slice(0, 8)}`,
    resultJson: { runId: result.runId, status: result.status, mode: result.mode, text: result.text, pendingApprovals: result.pendingApprovals },
  };

  if (result.status === "blocked") {
    return { ...fail("pal_no_model_access", result.text || "No BYOK key and no prepaid credit balance."), ...common };
  }
  if (result.status === "failed") {
    return { ...fail("pal_run_failed", result.error ?? "PAL run failed."), ...common };
  }
  return { exitCode: 0, signal: null, timedOut: false, ...common };
}
