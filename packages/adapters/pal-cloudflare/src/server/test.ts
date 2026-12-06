import type { AdapterEnvironmentCheck, AdapterEnvironmentTestContext, AdapterEnvironmentTestResult } from "@paperclipai/adapter-utils";
import { asString, parseObject } from "@paperclipai/adapter-utils/server-utils";
import { normalizeWorkspaceId, palFetch, readPalManifest } from "./client.js";
import { readSecret } from "./execute.js";

export async function testEnvironment(ctx: AdapterEnvironmentTestContext): Promise<AdapterEnvironmentTestResult> {
  const checks: AdapterEnvironmentCheck[] = [];
  const config = parseObject(ctx.config);
  const agentUrl = asString(config.agentUrl, "").trim();
  const secret = readSecret(config.env, "PAL_AGENT_SHARED_SECRET");
  const done = (): AdapterEnvironmentTestResult => ({
    adapterType: ctx.adapterType,
    status: checks.some((c) => c.level === "error") ? "fail" : checks.some((c) => c.level === "warn") ? "warn" : "pass",
    checks,
    testedAt: new Date().toISOString(),
  });

  if (!/^https?:\/\//.test(agentUrl)) checks.push({ code: "pal_agent_url_missing", level: "error", message: "agentUrl must be the PAL worker URL (https://…workers.dev).", hint: "Provision with infra/pal-backend (Terraform or scripts/create-agent.sh)." });
  if (!secret) checks.push({ code: "pal_secret_missing", level: "error", message: "env.PAL_AGENT_SHARED_SECRET is required.", hint: "Bind it as a secret; it is the worker's AGENT_SHARED_SECRET." });
  let workspaceId = "";
  try { workspaceId = normalizeWorkspaceId(asString(config.workspaceId, "").trim() || ctx.companyId); } catch (e) { checks.push({ code: "pal_workspace_invalid", level: "error", message: (e as Error).message }); }
  const manifestPath = asString(config.palManifestPath, "").trim();
  if (manifestPath) {
    try { const m = await readPalManifest(manifestPath); checks.push({ code: "pal_manifest_ok", level: "info", message: `PAL manifest ${m.hash}: ${m.skills.length} skills` }); }
    catch (e) { checks.push({ code: "pal_manifest_unreadable", level: "error", message: (e as Error).message }); }
  }
  if (checks.some((c) => c.level === "error")) return done();

  try {
    const health = await fetch(`${agentUrl.replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(8000) });
    checks.push(health.ok ? { code: "pal_health_ok", level: "info", message: "PAL runtime is reachable." } : { code: "pal_health_failed", level: "error", message: `GET /health returned ${health.status}` });
    const opts = { agentUrl, secret, workspaceId, signal: AbortSignal.timeout(8000) };
    const state = await palFetch<{ counts?: Record<string, number> }>(opts, "/state");
    if (state.status === 401) checks.push({ code: "pal_unauthorized", level: "error", message: "Shared secret rejected by the PAL runtime." });
    else if (state.status === 200) checks.push({ code: "pal_state_ok", level: "info", message: `Workspace ${workspaceId}: ${state.body.counts?.skills ?? 0} skills, ${state.body.counts?.pending_approvals ?? 0} pending approvals.` });
    const billing = await palFetch<{ mode?: string }>(opts, "/billing");
    if (billing.status === 200 && billing.body.mode === "none") checks.push({ code: "pal_no_model_access", level: "warn", message: "No BYOK key or credits for this workspace; runs will be refused until one is added in the studio." });
  } catch (e) {
    checks.push({ code: "pal_unreachable", level: "error", message: `PAL runtime unreachable: ${(e as Error).message}` });
  }
  return done();
}
