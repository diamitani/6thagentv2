import "server-only";
import type { StudioSession } from "./session";

/** Server-side call to the Cloudflare worker. The shared secret never reaches the browser. */
export async function agentFetch(session: StudioSession, path: string, init: RequestInit = {}) {
  const base = process.env.AGENT_URL;
  const secret = process.env.AGENT_SHARED_SECRET;
  if (!base || !secret) {
    return new Response(JSON.stringify({ error: "AGENT_URL / AGENT_SHARED_SECRET not configured" }), { status: 503, headers: { "content-type": "application/json" } });
  }
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${secret}`);
  headers.set("x-workspace-id", session.workspaceId);
  headers.set("x-actor", session.actor);
  try {
    return await fetch(`${base.replace(/\/$/, "")}/api${path}`, { ...init, headers, cache: "no-store" });
  } catch (e) {
    return new Response(JSON.stringify({ error: `agent unreachable: ${(e as Error).message}` }), { status: 502, headers: { "content-type": "application/json" } });
  }
}
