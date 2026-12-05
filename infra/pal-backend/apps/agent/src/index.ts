/**
 * Worker entry. Studio (server-side) calls  /api/*  with:
 *   Authorization: Bearer <AGENT_SHARED_SECRET>   x-workspace-id: <org uuid>   x-actor: <user email/id>
 * and the request is forwarded to that workspace's PalAgent Durable Object.
 * Files live in R2 under ws/<workspace>/... and are served only via short-lived HMAC-signed,
 * license-gated URLs (/files/...?exp=&sig=).
 */
import { getAgentByName } from "agents";
import { PalAgent } from "./agent";
import { hmac, safeEqual } from "./crypto";
import { licenseActive } from "./credits";
import type { Env } from "./types";

export { PalAgent };

const WS_RE = /^[A-Za-z0-9_-]{3,64}$/;
const TEXT_TYPES = /^(text\/|application\/(json|xml|x-yaml|yaml|csv))/;

function cors(env: Env, req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const allowed = env.ALLOWED_ORIGINS.split(",").map((s) => s.trim());
  return allowed.includes(origin)
    ? { "access-control-allow-origin": origin, "access-control-allow-headers": "authorization,content-type,x-workspace-id,x-actor", "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS", vary: "origin" }
    : {};
}

function withHeaders(res: Response, extra: Record<string, string>) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(extra)) r.headers.set(k, v);
  return r;
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

async function signFile(env: Env, ws: string, key: string, ttl = 600) {
  const exp = Math.floor(Date.now() / 1000) + Math.min(Math.max(ttl, 30), 3600);
  const sig = await hmac(env.AGENT_SHARED_SECRET, `${ws}|${key}|${exp}`);
  return `/files/${encodeURIComponent(ws)}/${key.split("/").map(encodeURIComponent).join("/")}?exp=${exp}&sig=${sig}`;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const h = cors(env, req);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    if (url.pathname === "/health") return json({ ok: true, agent: env.AGENT_SLUG });

    // Public, signed + license-gated file downloads.
    if (url.pathname.startsWith("/files/") && req.method === "GET") {
      const [, , wsRaw, ...rest] = url.pathname.split("/");
      const ws = decodeURIComponent(wsRaw ?? "");
      const key = rest.map(decodeURIComponent).join("/");
      const exp = Number(url.searchParams.get("exp"));
      const sig = url.searchParams.get("sig") ?? "";
      if (!WS_RE.test(ws) || !key || !exp || exp < Date.now() / 1000) return json({ error: "link expired" }, 403);
      if (!safeEqual(sig, await hmac(env.AGENT_SHARED_SECRET, `${ws}|${key}|${exp}`))) return json({ error: "bad signature" }, 403);
      if (env.SUPABASE_URL && !(await licenseActive(env, ws))) return json({ error: "license inactive" }, 402);
      const obj = await env.FILES.get(`ws/${ws}/${key}`);
      if (!obj) return json({ error: "not found" }, 404);
      return new Response(obj.body, { headers: { "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream", "cache-control": "private, no-store" } });
    }

    if (!url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404);

    // Studio -> worker auth.
    const auth = req.headers.get("authorization") ?? "";
    if (!env.AGENT_SHARED_SECRET || !safeEqual(auth, `Bearer ${env.AGENT_SHARED_SECRET}`)) return withHeaders(json({ error: "unauthorized" }, 401), h);
    const ws = req.headers.get("x-workspace-id") ?? "";
    if (!WS_RE.test(ws)) return withHeaders(json({ error: "x-workspace-id required" }, 400), h);

    // File upload -> R2 (+ ingest text files into knowledge) and URL signing.
    if (url.pathname.startsWith("/api/files/") && req.method === "PUT") {
      const key = url.pathname.slice("/api/files/".length).replace(/\.\.+/g, ".");
      const type = req.headers.get("content-type") ?? "application/octet-stream";
      const buf = await req.arrayBuffer();
      if (buf.byteLength > 25 * 1024 * 1024) return withHeaders(json({ error: "max 25MB" }, 413), h);
      await env.FILES.put(`ws/${ws}/${key}`, buf, { httpMetadata: { contentType: type } });
      let ingested: unknown = null;
      if (TEXT_TYPES.test(type)) {
        const agent = await getAgentByName(env.PalAgent as unknown as DurableObjectNamespace<PalAgent>, ws);
        ingested = await agent.ingestText(key.split("/").pop() ?? key, new TextDecoder().decode(buf), "file", undefined, `ws/${ws}/${key}`);
      }
      return withHeaders(json({ key, bytes: buf.byteLength, ingested, url: await signFile(env, ws, key) }), h);
    }
    if (url.pathname === "/api/files/sign" && req.method === "POST") {
      const { key, ttl } = await req.json<{ key: string; ttl?: number }>();
      return withHeaders(json({ url: await signFile(env, ws, key, ttl) }), h);
    }

    const agent = await getAgentByName(env.PalAgent as unknown as DurableObjectNamespace<PalAgent>, ws);
    const res = await agent.fetch(req);
    return withHeaders(res, h);
  },
} satisfies ExportedHandler<Env>;
