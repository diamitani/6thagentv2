// Composio v3 REST (fetch-only, Workers friendly). One Composio user per workspace.
import type { ApprovalRule } from "./types";

const BASE = "https://backend.composio.dev/api/v3";

export function composioUser(prefix: string, workspaceId: string) {
  return `${prefix}_${workspaceId}`;
}

export async function listConnections(apiKey: string, userId: string) {
  const res = await fetch(`${BASE}/connected_accounts?user_ids=${encodeURIComponent(userId)}&limit=100`, { headers: { "x-api-key": apiKey } });
  if (!res.ok) return { ok: false as const, status: res.status, items: [] as Array<{ toolkit: string; status: string }> };
  const data = (await res.json()) as { items?: Array<{ toolkit?: { slug?: string }; status?: string }> };
  return { ok: true as const, status: res.status, items: (data.items ?? []).map((i) => ({ toolkit: (i.toolkit?.slug ?? "").toLowerCase(), status: i.status ?? "UNKNOWN" })) };
}

export async function executeTool(apiKey: string, userId: string, slug: string, args: Record<string, unknown>) {
  const res = await fetch(`${BASE}/tools/execute/${encodeURIComponent(slug)}`, {
    method: "POST",
    headers: { "x-api-key": apiKey, "content-type": "application/json" },
    body: JSON.stringify({ user_id: userId, arguments: args, version: "latest" }),
  });
  const text = await res.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* keep text */ }
  return { ok: res.ok, status: res.status, body };
}

function globToRe(glob: string) {
  return new RegExp(`^${glob.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`, "i");
}

const RISKY = /(SEND|POST|CREATE|UPDATE|DELETE|REMOVE|PATCH|WRITE|INSERT|UPSERT|CHARGE|PAY|INVITE|PUBLISH|REPLY)/i;

/** First matching rule wins; otherwise risky verbs require approval and the rest fall back to the config default. */
export function decide(slug: string, rules: ApprovalRule[], fallback: ApprovalRule["action"]): ApprovalRule["action"] {
  for (const r of rules) if (globToRe(r.match).test(slug)) return r.action;
  if (RISKY.test(slug)) return fallback === "deny" ? "deny" : "require_approval";
  return fallback;
}
