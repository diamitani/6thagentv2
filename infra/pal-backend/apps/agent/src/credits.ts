/**
 * Prepaid credit ledger (Supabase) with a HARD STOP. The platform never fronts AI spend:
 * - BYOK workspaces: the customer's own key pays; nothing touches the ledger.
 * - Credit workspaces: each run first RESERVES max_run_cents against the org's paid balance
 *   (supabase function reserve_credits, row-locked). No reservation -> no model call.
 *   After the run we SETTLE the actual cost and release the rest.
 */
import type { Env } from "./types";

async function rpc<T>(env: Env, fn: string, args: Record<string, unknown>): Promise<T> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Supabase is not configured for credits");
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error(`supabase rpc ${fn} failed: ${res.status}`);
  return (await res.json()) as T;
}

export async function reserve(env: Env, orgId: string, runId: string, cents: number): Promise<boolean> {
  return rpc<boolean>(env, "reserve_credits", { p_org_id: orgId, p_run_id: runId, p_amount_cents: cents });
}

export async function settle(env: Env, runId: string, actualCents: number): Promise<void> {
  await rpc<unknown>(env, "settle_credits", { p_run_id: runId, p_actual_cents: actualCents });
}

export async function balance(env: Env, orgId: string): Promise<number | null> {
  try {
    return await rpc<number>(env, "credit_balance", { p_org_id: orgId });
  } catch {
    return null;
  }
}

export async function licenseActive(env: Env, orgId: string): Promise<boolean> {
  try {
    return await rpc<boolean>(env, "license_is_active", { p_org_id: orgId });
  } catch {
    return false;
  }
}

export function costCents(inputTokens: number, outputTokens: number, price: { input: number; output: number }) {
  return Math.ceil((inputTokens / 1e6) * price.input + (outputTokens / 1e6) * price.output);
}
