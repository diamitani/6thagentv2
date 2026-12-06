import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export interface PalClientOptions {
  agentUrl: string;
  secret: string;
  workspaceId: string;
  actor?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface PalChatResult {
  runId: string;
  status: "completed" | "failed" | "blocked";
  text: string;
  mode: "byok" | "credits" | "none";
  pendingApprovals: string[];
  error?: string;
}

export interface PalRunDetail {
  run: Record<string, unknown>;
  steps: Array<{ kind: string; name: string; input: unknown; output: unknown; created_at: string }>;
  approvals: Array<Record<string, unknown>>;
}

const WS_RE = /^[A-Za-z0-9_-]{3,64}$/;

export function normalizeWorkspaceId(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 64);
  if (!WS_RE.test(cleaned)) throw new Error(`invalid PAL workspace id: ${raw}`);
  return cleaned;
}

export async function palFetch<T>(opts: PalClientOptions, apiPath: string, init: RequestInit = {}): Promise<{ status: number; body: T }> {
  const f = opts.fetchImpl ?? fetch;
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${opts.secret}`);
  headers.set("x-workspace-id", opts.workspaceId);
  headers.set("x-actor", opts.actor ?? "paperclip");
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const res = await f(`${opts.agentUrl.replace(/\/$/, "")}/api${apiPath}`, { ...init, headers, signal: opts.signal });
  const text = await res.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* keep text */ }
  return { status: res.status, body: body as T };
}

export interface PalManifestBundle {
  hash: string;
  instructions: string | null;
  skills: Array<{ slug: string; name: string; description: string; category?: string; toolkits?: string[]; body: string }>;
}

/**
 * Reads PAL-compiled seeds produced by `create-agent --from agent.yaml`:
 *   <dir>/apps/agent/src/seed/{agent.config.json,skills.json}  or  <dir>/{agent.config.json,skills.json}
 */
export async function readPalManifest(manifestPath: string): Promise<PalManifestBundle> {
  const candidates = [path.join(manifestPath, "apps/agent/src/seed"), manifestPath];
  for (const dir of candidates) {
    const cfgFile = path.join(dir, "agent.config.json");
    try {
      const cfgRaw = await fs.readFile(cfgFile, "utf8");
      const skillsRaw = await fs.readFile(path.join(dir, "skills.json"), "utf8").catch(() => '{"skills":[]}');
      const cfg = JSON.parse(cfgRaw) as { persona?: { system_prompt?: string } };
      const skills = (JSON.parse(skillsRaw) as { skills?: PalManifestBundle["skills"] }).skills ?? [];
      const hash = createHash("sha256").update(cfgRaw).update(skillsRaw).digest("hex").slice(0, 16);
      return { hash, instructions: cfg.persona?.system_prompt ?? null, skills };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }
  throw new Error(`no PAL manifest (agent.config.json) found under ${manifestPath}`);
}

/** Pushes PAL instructions (as a new active version) and skills to the runtime. */
export async function syncPalManifest(opts: PalClientOptions, bundle: PalManifestBundle): Promise<{ instructionsVersion: number | null; skills: number }> {
  let instructionsVersion: number | null = null;
  if (bundle.instructions) {
    const r = await palFetch<{ version?: number; error?: string }>(opts, "/instructions", {
      method: "POST",
      body: JSON.stringify({ body: bundle.instructions, note: `Synced from PAL manifest ${bundle.hash}`, activate: true }),
    });
    if (r.status >= 400) throw new Error(`instruction sync failed: ${r.status} ${JSON.stringify(r.body)}`);
    instructionsVersion = r.body.version ?? null;
  }
  let n = 0;
  for (const s of bundle.skills) {
    const r = await palFetch(opts, "/skills", {
      method: "POST",
      body: JSON.stringify({ slug: s.slug, name: s.name, description: s.description, category: s.category, toolkits: s.toolkits ?? [], body: s.body, skill_md: s.body.startsWith("---") ? s.body : undefined }),
    });
    if (r.status < 400) n++;
  }
  return { instructionsVersion, skills: n };
}

/** Pushes company skills (already collected) to the runtime. Returns how many were accepted. */
export async function syncPalSkills(opts: PalClientOptions, skills: Array<{ slug: string; name: string; description: string; body: string }>): Promise<number> {
  let n = 0;
  for (const s of skills) {
    const r = await palFetch(opts, "/skills", {
      method: "POST",
      body: JSON.stringify({ slug: s.slug, name: s.name, description: s.description, category: "paperclip", toolkits: [], body: s.body, skill_md: s.body }),
    });
    if (r.status < 400) n++;
  }
  return n;
}
