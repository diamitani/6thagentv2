/**
 * PalAgent — one Durable Object per workspace (instance name = workspace/org id).
 * Its SQLite holds: instruction versions, skills (progressive disclosure), knowledge chunks,
 * memory, run traces + steps, approvals queue, settings (encrypted BYOK) and schedules.
 */
import { Agent } from "agents";
import { generateText, stepCountIs, tool } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { z } from "zod";
import configJson from "./seed/agent.config.json";
import skillsJson from "./seed/skills.json";
import knowledgeJson from "./seed/knowledge.json";
import type { AgentConfig, Env, SeedKnowledge, SeedSkill } from "./types";
import { compile, systemPrompt, type SkillCard } from "./pal";
import { chunkText, rank, type Chunk } from "./knowledge";
import { composioUser, decide, executeTool, listConnections } from "./composio";
import { decrypt, encrypt, last4 } from "./crypto";
import { costCents, reserve, settle, balance } from "./credits";

const CONFIG = configJson as unknown as AgentConfig;
const SEED_SKILLS = (skillsJson as { skills: SeedSkill[] }).skills;
const SEED_KNOWLEDGE = knowledgeJson as unknown as SeedKnowledge;

export const BYOK_PRESETS: Record<string, string> = {
  openai: "https://api.openai.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  anthropic: "https://api.anthropic.com/v1",
  groq: "https://api.groq.com/openai/v1",
  together: "https://api.together.xyz/v1",
};

type Row = Record<string, string | number | null>;
const now = () => new Date().toISOString();
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const parse = <T>(s: unknown, fallback: T): T => {
  try { return typeof s === "string" ? (JSON.parse(s) as T) : fallback; } catch { return fallback; }
};

export interface ChatResult {
  runId: string;
  status: "completed" | "failed" | "blocked";
  text: string;
  mode: "byok" | "credits" | "none";
  pendingApprovals: string[];
  error?: string;
}

export class PalAgent extends Agent<Env> {
  private ready = false;

  private migrate() {
    if (this.ready) return;
    this.sql`CREATE TABLE IF NOT EXISTS instructions (version INTEGER PRIMARY KEY, body TEXT NOT NULL, note TEXT, author TEXT, active INTEGER DEFAULT 0, created_at TEXT)`;
    this.sql`CREATE TABLE IF NOT EXISTS skills (slug TEXT PRIMARY KEY, name TEXT, description TEXT, category TEXT, toolkits TEXT, body TEXT, enabled INTEGER DEFAULT 1, source TEXT, updated_at TEXT)`;
    this.sql`CREATE TABLE IF NOT EXISTS knowledge_sources (id TEXT PRIMARY KEY, kind TEXT, title TEXT, uri TEXT, r2_key TEXT, sha256 TEXT, status TEXT, created_at TEXT)`;
    this.sql`CREATE TABLE IF NOT EXISTS knowledge_chunks (id TEXT PRIMARY KEY, source_id TEXT, title TEXT, text TEXT)`;
    this.sql`CREATE TABLE IF NOT EXISTS memory (id INTEGER PRIMARY KEY AUTOINCREMENT, fact TEXT, created_at TEXT)`;
    this.sql`CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, created_at TEXT, trigger TEXT, request TEXT, status TEXT, mode TEXT, model TEXT, instructions_version INTEGER, input_tokens INTEGER, output_tokens INTEGER, cost_cents INTEGER, text TEXT, error TEXT, ms INTEGER)`;
    this.sql`CREATE TABLE IF NOT EXISTS run_steps (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT, kind TEXT, name TEXT, input TEXT, output TEXT, created_at TEXT)`;
    this.sql`CREATE TABLE IF NOT EXISTS approvals (id TEXT PRIMARY KEY, run_id TEXT, tool TEXT, args TEXT, reason TEXT, status TEXT, created_at TEXT, decided_at TEXT, result TEXT)`;
    this.sql`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`;
    this.sql`CREATE TABLE IF NOT EXISTS schedules (id TEXT PRIMARY KEY, cron TEXT, prompt TEXT, schedule_id TEXT, created_at TEXT)`;
    const seeded = this.sql<Row>`SELECT value FROM settings WHERE key = 'seeded'`;
    if (!seeded.length) this.seed();
    this.ready = true;
  }

  private seed() {
    this.sql`INSERT OR IGNORE INTO instructions (version, body, note, author, active, created_at) VALUES (1, ${CONFIG.persona.system_prompt}, 'Seeded from agent.yaml', 'create-agent', 1, ${now()})`;
    for (const s of SEED_SKILLS) {
      this.sql`INSERT OR REPLACE INTO skills (slug, name, description, category, toolkits, body, enabled, source, updated_at) VALUES (${s.slug}, ${s.name}, ${s.description}, ${s.category ?? null}, ${JSON.stringify(s.toolkits ?? [])}, ${s.body}, 1, ${s.source ?? "seed"}, ${now()})`;
    }
    const titles = new Map(SEED_KNOWLEDGE.sources.map((s) => [s.id, s.title]));
    for (const src of SEED_KNOWLEDGE.sources) {
      this.sql`INSERT OR REPLACE INTO knowledge_sources (id, kind, title, uri, r2_key, sha256, status, created_at) VALUES (${src.id}, ${src.kind}, ${src.title}, ${src.uri ?? null}, ${src.r2_key ?? null}, ${src.sha256 ?? null}, ${src.status ?? "ingested"}, ${now()})`;
    }
    for (const c of SEED_KNOWLEDGE.chunks) {
      this.sql`INSERT OR REPLACE INTO knowledge_chunks (id, source_id, title, text) VALUES (${c.id}, ${c.source_id}, ${titles.get(c.source_id) ?? ""}, ${c.text})`;
    }
    this.sql`INSERT OR REPLACE INTO settings (key, value) VALUES ('seeded', ${now()})`;
  }

  async onStart() {
    this.migrate();
    // Re-register config schedules once per workspace.
    for (const s of CONFIG.schedules ?? []) {
      const exists = this.sql<Row>`SELECT id FROM schedules WHERE id = ${s.id}`;
      if (!exists.length) await this.addSchedule(s.id, s.cron, s.prompt);
    }
  }

  // ---------- settings / BYOK ----------
  private setting(key: string): string | null {
    const r = this.sql<Row>`SELECT value FROM settings WHERE key = ${key}`;
    return r.length ? String(r[0].value) : null;
  }
  private setSetting(key: string, value: string | null) {
    if (value === null) this.sql`DELETE FROM settings WHERE key = ${key}`;
    else this.sql`INSERT OR REPLACE INTO settings (key, value) VALUES (${key}, ${value})`;
  }

  private async byok(): Promise<{ apiKey: string; baseURL: string; model: string; provider: string } | null> {
    const ct = this.setting("byok_ciphertext");
    if (!ct) return null;
    return {
      apiKey: await decrypt(this.env.AGENT_ENCRYPTION_KEY, ct),
      baseURL: this.setting("byok_base_url") ?? BYOK_PRESETS.openai,
      model: this.setting("byok_model") ?? CONFIG.model.default,
      provider: this.setting("byok_provider") ?? "openai",
    };
  }

  // ---------- reads ----------
  activeInstructions(): { version: number; body: string } {
    const r = this.sql<Row>`SELECT version, body FROM instructions WHERE active = 1 ORDER BY version DESC LIMIT 1`;
    return r.length ? { version: Number(r[0].version), body: String(r[0].body) } : { version: 0, body: CONFIG.persona.system_prompt };
  }
  private skillCards(): SkillCard[] {
    return this.sql<Row>`SELECT slug, name, description, category FROM skills WHERE enabled = 1 ORDER BY slug`.map((r) => ({
      slug: String(r.slug), name: String(r.name), description: String(r.description), category: r.category ? String(r.category) : undefined,
    }));
  }
  private chunks(): Chunk[] {
    return this.sql<Row>`SELECT id, source_id, title, text FROM knowledge_chunks`.map((r) => ({ id: String(r.id), source_id: String(r.source_id), title: String(r.title ?? ""), text: String(r.text) }));
  }
  private step(runId: string, kind: string, name: string, input: unknown, output: unknown) {
    this.sql`INSERT INTO run_steps (run_id, kind, name, input, output, created_at) VALUES (${runId}, ${kind}, ${name}, ${JSON.stringify(input ?? null)}, ${JSON.stringify(output ?? null)}, ${now()})`;
  }

  // ---------- knowledge ingest ----------
  ingestText(title: string, text: string, kind: "prompt" | "file" | "link", uri?: string, r2Key?: string) {
    this.migrate();
    const id = crypto.randomUUID();
    this.sql`INSERT INTO knowledge_sources (id, kind, title, uri, r2_key, sha256, status, created_at) VALUES (${id}, ${kind}, ${title}, ${uri ?? null}, ${r2Key ?? null}, ${null}, 'ingested', ${now()})`;
    const parts = chunkText(text);
    parts.forEach((p, i) => this.sql`INSERT INTO knowledge_chunks (id, source_id, title, text) VALUES (${`${id}:${i}`}, ${id}, ${title}, ${p})`);
    return { id, chunks: parts.length };
  }

  // ---------- schedules ----------
  async addSchedule(id: string, cron: string, prompt: string) {
    const s = await this.schedule(cron, "runScheduled", { id, prompt });
    this.sql`INSERT OR REPLACE INTO schedules (id, cron, prompt, schedule_id, created_at) VALUES (${id}, ${cron}, ${prompt}, ${s.id}, ${now()})`;
    return s.id;
  }
  async runScheduled(payload: { id: string; prompt: string }) {
    await this.chat(payload.prompt, { trigger: `schedule:${payload.id}` });
  }

  // ---------- the run loop ----------
  async chat(request: string, opts: { trigger?: string; instructionsOverride?: string } = {}): Promise<ChatResult> {
    this.migrate();
    const runId = crypto.randomUUID();
    const started = Date.now();
    const inst = this.activeInstructions();
    const instructions = opts.instructionsOverride ?? inst.body;
    const version = opts.instructionsOverride ? -1 : inst.version;
    this.sql`INSERT INTO runs (id, created_at, trigger, request, status, mode, model, instructions_version) VALUES (${runId}, ${now()}, ${opts.trigger ?? "chat"}, ${request}, 'running', 'none', '', ${version})`;
    const pending: string[] = [];

    // Payment routing: BYOK first, then prepaid credits with a hard-stop reservation, else refuse.
    const key = await this.byok();
    let mode: ChatResult["mode"] = "none";
    let model;
    let modelId = "";
    let reserved = false;
    if (key) {
      mode = "byok";
      modelId = key.model;
      const p = createOpenAI({ apiKey: key.apiKey, baseURL: key.baseURL });
      model = key.provider === "openai" ? p(modelId) : p.chat(modelId);
    } else if (CONFIG.billing.credits.enabled && this.env.CREDITS_PROVIDER_API_KEY) {
      try {
        reserved = await reserve(this.env, this.name, runId, CONFIG.billing.credits.max_run_cents);
      } catch (e) {
        reserved = false;
        this.step(runId, "billing", "reserve_error", null, String(e));
      }
      if (reserved) {
        mode = "credits";
        modelId = CONFIG.billing.credits.model;
        model = createOpenAI({ apiKey: this.env.CREDITS_PROVIDER_API_KEY, baseURL: this.env.CREDITS_BASE_URL }).chat(modelId);
      }
    }
    if (!model) {
      const msg = CONFIG.billing.credits.enabled
        ? "No model access: add your own API key (BYOK, discounted) or buy prepaid credits."
        : "No model access: add your own API key (BYOK) in Studio > Billing.";
      this.sql`UPDATE runs SET status = 'blocked', error = ${msg}, ms = ${Date.now() - started} WHERE id = ${runId}`;
      return { runId, status: "blocked", text: msg, mode, pendingApprovals: [] };
    }

    // PAL pre-pass
    const skills = this.skillCards();
    const manifest = compile(request, CONFIG, skills);
    this.step(runId, "pal", "compile", { request }, manifest);
    const memory = this.sql<Row>`SELECT fact FROM memory ORDER BY id DESC LIMIT 20`.map((r) => String(r.fact));
    const composioUserId = composioUser(CONFIG.composio.user_id_prefix, this.name);

    const tools = {
      load_skill: tool({
        description: "Load the full instructions of one skill from the menu before using it.",
        inputSchema: z.object({ slug: z.string() }),
        execute: async ({ slug }) => {
          const r = this.sql<Row>`SELECT body FROM skills WHERE slug = ${slug} AND enabled = 1`;
          return r.length ? String(r[0].body) : `No enabled skill named ${slug}.`;
        },
      }),
      search_knowledge: tool({
        description: "Search the agent's knowledge base (ingested prompts, files and links).",
        inputSchema: z.object({ query: z.string() }),
        execute: async ({ query }) => rank(query, this.chunks(), 5).map((c) => ({ source: c.title, text: c.text.slice(0, 1500) })),
      }),
      remember: tool({
        description: "Save a durable fact about this workspace for future runs.",
        inputSchema: z.object({ fact: z.string().max(500) }),
        execute: async ({ fact }) => {
          this.sql`INSERT INTO memory (fact, created_at) VALUES (${fact}, ${now()})`;
          return "saved";
        },
      }),
      list_connections: tool({
        description: "List which Composio toolkits this workspace has connected.",
        inputSchema: z.object({}),
        execute: async () => {
          if (!this.env.COMPOSIO_API_KEY) return { error: "Composio is not configured" };
          const r = await listConnections(this.env.COMPOSIO_API_KEY, composioUserId);
          return r.items;
        },
      }),
      composio_execute: tool({
        description: "Run a Composio tool by slug (e.g. HUBSPOT_LIST_CONTACTS). Side-effecting tools are queued for human approval.",
        inputSchema: z.object({ tool_slug: z.string(), arguments: z.record(z.string(), z.unknown()) }),
        execute: async ({ tool_slug, arguments: args }) => {
          const action = decide(tool_slug, CONFIG.approvals.rules, CONFIG.approvals.default);
          if (action === "deny") return { status: "denied", reason: "Blocked by approval rules." };
          if (action === "require_approval") {
            const id = crypto.randomUUID();
            this.sql`INSERT INTO approvals (id, run_id, tool, args, reason, status, created_at) VALUES (${id}, ${runId}, ${tool_slug}, ${JSON.stringify(args)}, 'approval rule', 'pending', ${now()})`;
            pending.push(id);
            return { status: "queued_for_approval", approval_id: id, note: "Not executed. Tell the user it awaits their approval in Studio." };
          }
          if (!this.env.COMPOSIO_API_KEY) return { status: "error", reason: "Composio is not configured" };
          return executeTool(this.env.COMPOSIO_API_KEY, composioUserId, tool_slug, args);
        },
      }),
    };

    let inputTokens = 0;
    let outputTokens = 0;
    try {
      const result = await generateText({
        model,
        system: systemPrompt(CONFIG, instructions, skills, manifest, memory),
        prompt: request,
        temperature: CONFIG.model.temperature,
        tools,
        stopWhen: stepCountIs(CONFIG.model.max_steps ?? 8),
        onStepFinish: (s) => {
          for (const c of s.toolCalls ?? []) this.step(runId, "tool_call", c.toolName, c.input, null);
          for (const r of s.toolResults ?? []) this.step(runId, "tool_result", r.toolName, null, r.output);
          if (s.text) this.step(runId, "model", "text", null, s.text.slice(0, 4000));
        },
      });
      inputTokens = result.totalUsage?.inputTokens ?? 0;
      outputTokens = result.totalUsage?.outputTokens ?? 0;
      const cost = mode === "credits" ? costCents(inputTokens, outputTokens, CONFIG.billing.credits.price_per_mtok_cents) : 0;
      if (reserved) await settle(this.env, runId, Math.min(cost, CONFIG.billing.credits.max_run_cents));
      this.sql`UPDATE runs SET status = 'completed', mode = ${mode}, model = ${modelId}, input_tokens = ${inputTokens}, output_tokens = ${outputTokens}, cost_cents = ${cost}, text = ${result.text}, ms = ${Date.now() - started} WHERE id = ${runId}`;
      return { runId, status: "completed", text: result.text, mode, pendingApprovals: pending };
    } catch (e) {
      if (reserved) await settle(this.env, runId, 0).catch(() => undefined);
      const err = e instanceof Error ? e.message : String(e);
      this.sql`UPDATE runs SET status = 'failed', mode = ${mode}, model = ${modelId}, error = ${err}, ms = ${Date.now() - started} WHERE id = ${runId}`;
      return { runId, status: "failed", text: "", mode, pendingApprovals: pending, error: err };
    }
  }

  async decideApproval(id: string, decision: "approve" | "reject", by: string) {
    const r = this.sql<Row>`SELECT * FROM approvals WHERE id = ${id} AND status = 'pending'`;
    if (!r.length) return { ok: false, error: "not found or already decided" };
    if (decision === "reject") {
      this.sql`UPDATE approvals SET status = 'rejected', decided_at = ${now()}, result = ${JSON.stringify({ by })} WHERE id = ${id}`;
      return { ok: true, status: "rejected" };
    }
    if (!this.env.COMPOSIO_API_KEY) return { ok: false, error: "Composio is not configured" };
    // Execute EXACTLY the stored arguments that the human reviewed.
    const out = await executeTool(this.env.COMPOSIO_API_KEY, composioUser(CONFIG.composio.user_id_prefix, this.name), String(r[0].tool), parse(r[0].args, {}));
    this.sql`UPDATE approvals SET status = ${out.ok ? "executed" : "failed"}, decided_at = ${now()}, result = ${JSON.stringify({ by, status: out.status, body: out.body })} WHERE id = ${id}`;
    this.step(String(r[0].run_id), "approval", String(r[0].tool), { approval_id: id, by }, out);
    return { ok: out.ok, status: out.ok ? "executed" : "failed", result: out.body };
  }

  // ---------- HTTP API (called by the worker after auth) ----------
  async onRequest(request: Request): Promise<Response> {
    this.migrate();
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api/, "");
    const method = request.method;
    const body = method === "GET" || method === "DELETE" ? {} : await request.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
    const actor = request.headers.get("x-actor") ?? "studio";

    if (path === "/state" && method === "GET") {
      const inst = this.activeInstructions();
      return json({
        workspace: this.name,
        agent: { slug: CONFIG.slug, name: CONFIG.name, description: CONFIG.description, greeting: CONFIG.persona.greeting },
        instructions: inst,
        counts: {
          skills: this.sql<Row>`SELECT COUNT(*) AS n FROM skills WHERE enabled = 1`[0].n,
          knowledge_sources: this.sql<Row>`SELECT COUNT(*) AS n FROM knowledge_sources`[0].n,
          runs: this.sql<Row>`SELECT COUNT(*) AS n FROM runs`[0].n,
          pending_approvals: this.sql<Row>`SELECT COUNT(*) AS n FROM approvals WHERE status = 'pending'`[0].n,
        },
        composio_toolkits: CONFIG.composio.toolkits,
      });
    }
    if (path === "/instructions" && method === "GET") {
      return json({ versions: this.sql<Row>`SELECT version, body, note, author, active, created_at FROM instructions ORDER BY version DESC` });
    }
    if (path === "/instructions" && method === "POST") {
      const text = String(body.body ?? "").trim();
      if (!text) return json({ error: "body required" }, 400);
      const next = Number(this.sql<Row>`SELECT COALESCE(MAX(version), 0) + 1 AS v FROM instructions`[0].v);
      const activate = body.activate !== false;
      if (activate) this.sql`UPDATE instructions SET active = 0`;
      this.sql`INSERT INTO instructions (version, body, note, author, active, created_at) VALUES (${next}, ${text}, ${String(body.note ?? "")}, ${actor}, ${activate ? 1 : 0}, ${now()})`;
      return json({ version: next, active: activate });
    }
    if (path === "/instructions/activate" && method === "POST") {
      const v = Number(body.version);
      if (!this.sql<Row>`SELECT version FROM instructions WHERE version = ${v}`.length) return json({ error: "no such version" }, 404);
      this.sql`UPDATE instructions SET active = CASE WHEN version = ${v} THEN 1 ELSE 0 END`;
      return json({ active: v });
    }
    if (path === "/skills" && method === "GET") {
      return json({ skills: this.sql<Row>`SELECT slug, name, description, category, toolkits, enabled, source, updated_at, length(body) AS chars FROM skills ORDER BY category, slug` });
    }
    if (path === "/skills" && method === "POST") {
      // Accepts parsed fields or a raw SKILL.md (frontmatter name/description).
      const raw = String(body.skill_md ?? "");
      const fm = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
      const get = (k: string) => fm?.[1].match(new RegExp(`^${k}:\\s*"?(.*?)"?\\s*$`, "m"))?.[1];
      const slug = String(body.slug ?? get("name") ?? "").toLowerCase().replace(/[^a-z0-9-]+/g, "-");
      const description = String(body.description ?? get("description") ?? "");
      if (!slug || !description) return json({ error: "SKILL.md needs frontmatter name and description" }, 400);
      this.sql`INSERT OR REPLACE INTO skills (slug, name, description, category, toolkits, body, enabled, source, updated_at) VALUES (${slug}, ${String(body.name ?? slug)}, ${description}, ${body.category ? String(body.category) : null}, ${JSON.stringify(body.toolkits ?? [])}, ${raw || String(body.body ?? "")}, 1, ${actor}, ${now()})`;
      return json({ slug });
    }
    const skillMatch = path.match(/^\/skills\/([a-z0-9-]+)$/);
    if (skillMatch && method === "GET") {
      const r = this.sql<Row>`SELECT * FROM skills WHERE slug = ${skillMatch[1]}`;
      return r.length ? json(r[0]) : json({ error: "not found" }, 404);
    }
    if (skillMatch && method === "PATCH") {
      this.sql`UPDATE skills SET enabled = ${body.enabled ? 1 : 0}, updated_at = ${now()} WHERE slug = ${skillMatch[1]}`;
      return json({ slug: skillMatch[1], enabled: !!body.enabled });
    }
    if (skillMatch && method === "DELETE") {
      this.sql`DELETE FROM skills WHERE slug = ${skillMatch[1]}`;
      return json({ deleted: skillMatch[1] });
    }
    if (path === "/chat" && method === "POST") {
      const message = String(body.message ?? "").trim();
      if (!message) return json({ error: "message required" }, 400);
      const out = await this.chat(message, { trigger: String(body.trigger ?? "chat"), instructionsOverride: body.instructions_override ? String(body.instructions_override) : undefined });
      return json(out, out.status === "blocked" ? 402 : 200);
    }
    if (path === "/runs" && method === "GET") {
      return json({ runs: this.sql<Row>`SELECT id, created_at, trigger, substr(request, 1, 200) AS request, status, mode, model, instructions_version, input_tokens, output_tokens, cost_cents, ms, error FROM runs ORDER BY created_at DESC LIMIT 100` });
    }
    const runMatch = path.match(/^\/runs\/([0-9a-f-]+)$/);
    if (runMatch && method === "GET") {
      const run = this.sql<Row>`SELECT * FROM runs WHERE id = ${runMatch[1]}`;
      if (!run.length) return json({ error: "not found" }, 404);
      const steps = this.sql<Row>`SELECT kind, name, input, output, created_at FROM run_steps WHERE run_id = ${runMatch[1]} ORDER BY id`.map((s) => ({ ...s, input: parse(s.input, null), output: parse(s.output, null) }));
      const approvals = this.sql<Row>`SELECT id, tool, args, status, decided_at FROM approvals WHERE run_id = ${runMatch[1]}`;
      return json({ run: run[0], steps, approvals });
    }
    if (path === "/approvals" && method === "GET") {
      return json({ approvals: this.sql<Row>`SELECT * FROM approvals ORDER BY created_at DESC LIMIT 100`.map((a) => ({ ...a, args: parse(a.args, {}) })) });
    }
    const apMatch = path.match(/^\/approvals\/([0-9a-f-]+)$/);
    if (apMatch && method === "POST") {
      const d = body.decision === "approve" ? "approve" : "reject";
      return json(await this.decideApproval(apMatch[1], d, actor));
    }
    if (path === "/billing" && method === "GET") {
      const hasByok = !!this.setting("byok_ciphertext");
      return json({
        mode: hasByok ? "byok" : CONFIG.billing.credits.enabled ? "credits" : "none",
        byok: hasByok ? { provider: this.setting("byok_provider"), model: this.setting("byok_model"), key: this.setting("byok_last4") } : null,
        byok_discount_pct: CONFIG.billing.byok_discount_pct,
        credits: { enabled: CONFIG.billing.credits.enabled, balance_cents: CONFIG.billing.credits.enabled ? await balance(this.env, this.name) : null, max_run_cents: CONFIG.billing.credits.max_run_cents },
        tiers: CONFIG.billing.tiers,
        presets: Object.keys(BYOK_PRESETS),
      });
    }
    if (path === "/byok" && method === "POST") {
      const apiKey = String(body.api_key ?? "");
      const provider = String(body.provider ?? "openai");
      if (apiKey.length < 10) return json({ error: "api_key required" }, 400);
      this.setSetting("byok_ciphertext", await encrypt(this.env.AGENT_ENCRYPTION_KEY, apiKey));
      this.setSetting("byok_provider", provider);
      this.setSetting("byok_base_url", String(body.base_url ?? BYOK_PRESETS[provider] ?? BYOK_PRESETS.openai));
      this.setSetting("byok_model", String(body.model ?? CONFIG.model.default));
      this.setSetting("byok_last4", last4(apiKey));
      return json({ ok: true, provider, key: last4(apiKey) });
    }
    if (path === "/byok" && method === "DELETE") {
      for (const k of ["byok_ciphertext", "byok_provider", "byok_base_url", "byok_model", "byok_last4"]) this.setSetting(k, null);
      return json({ ok: true });
    }
    if (path === "/knowledge" && method === "GET") {
      return json({ sources: this.sql<Row>`SELECT s.*, (SELECT COUNT(*) FROM knowledge_chunks c WHERE c.source_id = s.id) AS chunks FROM knowledge_sources s ORDER BY created_at DESC` });
    }
    if (path === "/knowledge" && method === "POST") {
      const text = String(body.text ?? "");
      if (!text.trim()) return json({ error: "text required" }, 400);
      const kind = body.kind === "file" || body.kind === "link" ? body.kind : "prompt";
      return json(this.ingestText(String(body.title ?? "Untitled"), text, kind, body.uri ? String(body.uri) : undefined, body.r2_key ? String(body.r2_key) : undefined));
    }
    if (path === "/memory" && method === "GET") {
      return json({ memory: this.sql<Row>`SELECT * FROM memory ORDER BY id DESC LIMIT 200` });
    }
    if (path === "/schedules" && method === "GET") {
      return json({ schedules: this.sql<Row>`SELECT * FROM schedules ORDER BY created_at` });
    }
    if (path === "/schedules" && method === "POST") {
      const cron = String(body.cron ?? "");
      const prompt = String(body.prompt ?? "");
      if (!cron || !prompt) return json({ error: "cron and prompt required" }, 400);
      const id = String(body.id ?? crypto.randomUUID());
      return json({ id, schedule_id: await this.addSchedule(id, cron, prompt) });
    }
    const schMatch = path.match(/^\/schedules\/([\w-]+)$/);
    if (schMatch && method === "DELETE") {
      const r = this.sql<Row>`SELECT schedule_id FROM schedules WHERE id = ${schMatch[1]}`;
      if (r.length && r[0].schedule_id) await this.cancelSchedule(String(r[0].schedule_id));
      this.sql`DELETE FROM schedules WHERE id = ${schMatch[1]}`;
      return json({ deleted: schMatch[1] });
    }
    return json({ error: "not found", path }, 404);
  }
}
