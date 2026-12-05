/**
 * create-agent --from agent.yaml [--out <dir>] [--dry-run] [--offline] [--force]
 *
 * agent.yaml is a PAL intake (diamitani/pal-agent-builder agent-intake schema) plus a
 * `backend:` block for the default backend. The CLI:
 *   1. validates the intake with the vendored PAL Agent Builder generator (same rules,
 *      same secret redaction, same approval-gate policy),
 *   2. compiles the PAL package (soul.md, manifest.json, BUILD_PROMPT.md, skills kit, ...)
 *      into <out>/agent/pal/ and a filled covenant.md (agent-infrastructure-template v1.0),
 *   3. copies this template (apps/agent, apps/studio, supabase, infra, scripts),
 *   4. ingests inputs: prompts, local files (-> seed-files/ for R2 + chunked knowledge),
 *      links (fetched, HTML stripped, chunked),
 *   5. seeds skills from SKILL.md paths/dirs/URLs or a skills.json manifest,
 *   6. writes apps/agent/src/seed/*.json + studio config and rewrites the agent slug.
 * It never provisions cloud resources or reads secrets. Provision with Terraform or
 * scripts/create-agent.sh afterwards.
 */
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import YAML from "yaml";

const require = createRequire(import.meta.url);
const PAL = require("../vendor/pal-agent-builder/generator.cjs");
const TEMPLATE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const COPY_DIRS = ["apps/agent", "apps/studio", "supabase", "infra/terraform", "scripts", "cli", "skill"];
const COPY_FILES = ["package.json", "package-lock.json", ".gitignore", "README.md"];
const SKIP = new Set(["node_modules", ".next", ".wrangler", ".terraform", ".vercel", "tsconfig.tsbuildinfo", ".terraform.lock.hcl", "terraform.tfstate", "terraform.tfstate.backup"]);
const TEXT_EXT = new Set([".md", ".markdown", ".txt", ".csv", ".tsv", ".json", ".yaml", ".yml", ".html", ".htm", ".xml"]);

export function parseArgs(argv) {
  const a = { from: null, out: null, dryRun: false, offline: false, force: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === "--from" || v === "-f") a.from = argv[++i];
    else if (v === "--out" || v === "-o") a.out = argv[++i];
    else if (v === "--dry-run") a.dryRun = true;
    else if (v === "--offline") a.offline = true;
    else if (v === "--force") a.force = true;
    else if (v === "--help" || v === "-h") a.help = true;
    else if (v === "--from=" || v.startsWith("--from=")) a.from = v.slice(7);
    else if (v.startsWith("--out=")) a.out = v.slice(6);
    else throw new Error(`unknown argument: ${v}`);
  }
  return a;
}

const HELP = `create-agent --from agent.yaml [--out ./my-agent] [--dry-run] [--offline] [--force]

  --from     PAL intake + backend spec (see examples/tiny-faq/agent.yaml)
  --out      target directory (default ./<agent_slug>)
  --dry-run  compile + validate + show the plan; write nothing
  --offline  don't fetch links or remote skills (recorded as pending)
  --force    allow writing into a non-empty --out directory`;

// ---------------- helpers ----------------
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const slugify = (s) => PAL.slugify(String(s ?? ""));
const isUrl = (s) => /^https?:\/\//i.test(String(s ?? ""));

export function chunkText(text, size = 1200, overlap = 150) {
  const clean = String(text).replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
  const out = [];
  let i = 0;
  while (i < clean.length) {
    let end = Math.min(clean.length, i + size);
    if (end < clean.length) {
      const para = clean.lastIndexOf("\n\n", end);
      if (para > i + size / 2) end = para;
    }
    out.push(clean.slice(i, end).trim());
    if (end >= clean.length) break;
    i = Math.max(end - overlap, i + 1);
  }
  return out.filter(Boolean);
}

export function htmlToText(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article|br)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .trim();
}

export function parseSkillMd(md, fallbackSlug) {
  const m = String(md).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  let fm = {};
  if (m) {
    try { fm = YAML.parse(m[1]) ?? {}; } catch { fm = {}; }
  }
  const slug = slugify(fm.name ?? fallbackSlug);
  const title = String(md).match(/^#\s+(.+)$/m)?.[1]?.trim();
  return {
    slug,
    name: title ?? String(fm.name ?? slug),
    description: String(fm.description ?? "").trim(),
    category: fm.metadata?.category ? String(fm.metadata.category) : undefined,
    body: String(md),
  };
}

async function fetchText(url, timeoutMs = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { "user-agent": "pal-create-agent/0.1 (+https://github.com/diamitani/pal-agent-template)" }, redirect: "follow" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = res.headers.get("content-type") ?? "";
    const body = await res.text();
    return { type, body };
  } finally {
    clearTimeout(t);
  }
}

function readLocalText(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".pdf") {
    try { return execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }); } catch { return null; }
  }
  if (!TEXT_EXT.has(ext)) return null;
  const raw = fs.readFileSync(file, "utf8");
  return ext === ".html" || ext === ".htm" ? htmlToText(raw) : raw;
}

// ---------------- spec ----------------
export function loadSpec(file) {
  const raw = fs.readFileSync(file, "utf8");
  const spec = YAML.parse(raw);
  if (!spec || typeof spec !== "object") throw new Error(`${file} is empty or not YAML`);
  return spec;
}

/** Split agent.yaml into the PAL intake (everything except `backend`) and the backend block. */
export function splitSpec(spec) {
  const { backend = {}, ...intake } = spec;
  return { intake, backend };
}

function toolkitOf(provider) {
  return String(provider ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function compileConfig(intake, backend, manifest, soulMd) {
  const slug = manifest.agent_id;
  const req = intake.requester ?? {};
  const job = intake.job ?? {};
  const gates = intake.approval_gates ?? {};
  const persona = backend.persona ?? {};

  const nonGoals = (job.non_goals ?? []).map((g) => `- ${g}`).join("\n");
  const alwaysGate = (gates.always_gate ?? []).map((g) => `- ${g}`).join("\n");
  const systemPrompt = [
    persona.system_prompt?.trim() || soulMd,
    "",
    "## Job to be done",
    job.situation ? `When: ${job.situation}` : null,
    job.motivation ? `Why: ${job.motivation}` : null,
    job.outcome ? `Outcome: ${job.outcome}` : null,
    job.success_metric ? `Success metric: ${job.success_metric}` : null,
    nonGoals ? `\nNon-goals (never do these):\n${nonGoals}` : null,
    alwaysGate ? `\nAlways require human approval before:\n${alwaysGate}` : null,
    gates.approver ? `\nApprover: ${gates.approver}.` : null,
  ].filter((l) => l !== null).join("\n");

  // Approval rules: explicit backend rules first, then gates derived from the PAL tool-permission matrix.
  const rules = [...(backend.approvals?.rules ?? [])];
  for (const row of manifest.tool_permission_matrix ?? []) {
    const tk = toolkitOf(row.suggested_provider);
    if (!tk) continue;
    if (row.approval_gate === "elevated-approval" || row.approval_gate === "require-approval") {
      rules.push({ match: `${tk.toUpperCase()}_*`, action: "require_approval", reason: `PAL gate (${row.approval_gate}): ${row.logical_tool}` });
    }
  }
  const toolkits = [...new Set([...(backend.composio?.toolkits ?? []), ...(intake.tools_needed ?? []).map((t) => toolkitOf(t.suggested_provider)).filter(Boolean)])];

  const credits = backend.billing?.credits ?? {};
  return {
    slug,
    name: backend.name ?? PAL.slugify(slug).replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    description: backend.description ?? req.goal_statement ?? "",
    persona: { system_prompt: systemPrompt, greeting: persona.greeting ?? `Hi, I'm ${backend.name ?? slug}. What should we work on?` },
    model: { default: backend.model?.default ?? "gpt-4.1-mini", temperature: backend.model?.temperature ?? 0.3, max_steps: backend.model?.max_steps ?? 8 },
    pal: { required_inputs: backend.pal?.required_inputs ?? [], defaults: backend.pal?.defaults ?? {} },
    composio: { toolkits, user_id_prefix: backend.composio?.user_id_prefix ?? slug.replace(/-/g, "_") },
    approvals: {
      // High-risk / sensitive intakes can never default to "allow".
      default: backend.approvals?.default ?? "require_approval",
      rules,
    },
    billing: {
      currency: backend.billing?.currency ?? "usd",
      byok_discount_pct: backend.billing?.byok_discount_pct ?? 50,
      credits: {
        enabled: credits.enabled ?? true,
        max_run_cents: credits.max_run_cents ?? 50,
        price_per_mtok_cents: credits.price_per_mtok_cents ?? { input: 60, output: 240 },
        model: credits.model ?? "openai/gpt-4.1-mini",
      },
      tiers: backend.billing?.tiers ?? [],
    },
    schedules: backend.schedules ?? [],
    pal_meta: {
      project_id: intake.project_id,
      classification: intake.classification,
      deploy: intake.deploy,
      always_gate: gates.always_gate ?? [],
      approver: gates.approver ?? null,
    },
  };
}

// ---------------- skills ----------------
export async function loadSkills(sources, baseDir, { offline }) {
  const out = new Map();
  const report = [];
  const add = (s, source) => {
    if (!s.slug || !s.description) { report.push({ source, status: "skipped: missing name/description frontmatter" }); return; }
    out.set(s.slug, { ...s, source });
  };
  for (const src of sources ?? []) {
    const entry = typeof src === "string" ? (isUrl(src) ? { url: src } : { path: src }) : src;
    try {
      if (entry.manifest) {
        const mPath = path.resolve(baseDir, entry.manifest);
        const manifest = JSON.parse(fs.readFileSync(mPath, "utf8"));
        const mDir = path.dirname(mPath);
        for (const s of manifest.skills ?? []) {
          const file = path.resolve(mDir, s.path ?? `skills/${s.slug}/SKILL.md`);
          const parsed = fs.existsSync(file) ? parseSkillMd(fs.readFileSync(file, "utf8"), s.slug) : { slug: s.slug, name: s.name, description: s.description, body: s.description };
          add({ ...parsed, slug: s.slug ?? parsed.slug, name: s.name ?? parsed.name, description: s.description ?? parsed.description, category: s.category ?? parsed.category, toolkits: s.composio_toolkits ?? [] }, entry.manifest);
        }
        report.push({ source: entry.manifest, status: `manifest: ${manifest.skills?.length ?? 0} skills` });
      } else if (entry.dir) {
        const dir = path.resolve(baseDir, entry.dir);
        let n = 0;
        for (const d of fs.readdirSync(dir)) {
          const f = path.join(dir, d, "SKILL.md");
          if (fs.existsSync(f)) { add(parseSkillMd(fs.readFileSync(f, "utf8"), d), path.join(entry.dir, d)); n++; }
        }
        report.push({ source: entry.dir, status: `dir: ${n} skills` });
      } else if (entry.path) {
        const f = path.resolve(baseDir, entry.path);
        add(parseSkillMd(fs.readFileSync(f, "utf8"), path.basename(path.dirname(f))), entry.path);
        report.push({ source: entry.path, status: "ok" });
      } else if (entry.url) {
        if (offline) { report.push({ source: entry.url, status: "pending (offline)" }); continue; }
        const raw = entry.url.replace(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\//, "https://raw.githubusercontent.com/$1/$2/");
        const { body } = await fetchText(raw);
        add(parseSkillMd(body, path.basename(path.dirname(new URL(raw).pathname))), entry.url);
        report.push({ source: entry.url, status: "ok" });
      }
    } catch (e) {
      report.push({ source: JSON.stringify(entry), status: `error: ${e.message}` });
    }
  }
  return { skills: [...out.values()], report };
}

// ---------------- knowledge ----------------
export async function ingestInputs(intake, backend, baseDir, { offline }) {
  const sources = [];
  const chunks = [];
  const files = [];
  const report = [];
  const addSource = (src, text) => {
    sources.push(src);
    chunkText(text).forEach((c, i) => chunks.push({ id: `${src.id}:${i}`, source_id: src.id, text: c }));
  };

  const inputs = backend.inputs ?? {};
  (inputs.prompts ?? []).forEach((p, i) => {
    const text = typeof p === "string" ? p : p.text;
    const title = typeof p === "string" ? `Prompt ${i + 1}` : p.title ?? `Prompt ${i + 1}`;
    const red = PAL.redactSecrets(text);
    addSource({ id: `prompt-${i + 1}`, kind: "prompt", title, sha256: sha256(red.text), status: red.redacted ? "ingested (secrets redacted)" : "ingested" }, red.text);
  });

  const fg = intake.file_gathering ?? {};
  const fileRefs = [...(inputs.files ?? []), ...(fg.files ?? []).map((f) => f.ref).filter((r) => r && !isUrl(r) && fs.existsSync(path.resolve(baseDir, r)))];
  for (const ref of [...new Set(fileRefs)]) {
    const abs = path.resolve(baseDir, ref);
    if (!fs.existsSync(abs)) { report.push({ input: ref, status: "missing" }); continue; }
    const buf = fs.readFileSync(abs);
    const name = path.basename(abs);
    const r2Key = `seed/${name}`;
    files.push({ abs, name, r2Key, bytes: buf.length, sha256: sha256(buf) });
    const text = readLocalText(abs);
    const id = `file-${slugify(name)}`;
    if (text) {
      const red = PAL.redactSecrets(text);
      addSource({ id, kind: "file", title: name, uri: ref, r2_key: r2Key, sha256: sha256(buf), status: red.redacted ? "ingested (secrets redacted)" : "ingested" }, red.text);
      report.push({ input: ref, status: "ingested" });
    } else {
      sources.push({ id, kind: "file", title: name, uri: ref, r2_key: r2Key, sha256: sha256(buf), status: "stored (binary, not chunked)" });
      report.push({ input: ref, status: "stored only" });
    }
  }

  const links = [...new Set([...(inputs.links ?? []), ...(fg.knowledge_sources ?? []).filter(isUrl)])];
  for (const url of links) {
    const id = `link-${sha256(url).slice(0, 10)}`;
    if (offline) { sources.push({ id, kind: "link", title: url, uri: url, status: "pending (offline)" }); report.push({ input: url, status: "pending (offline)" }); continue; }
    try {
      const { type, body } = await fetchText(url);
      const text = /html/i.test(type) || /^\s*</.test(body) ? htmlToText(body) : body;
      const title = body.match(/<title[^>]*>([^<]{1,200})<\/title>/i)?.[1]?.trim() || url;
      addSource({ id, kind: "link", title, uri: url, sha256: sha256(text), status: "ingested" }, PAL.redactSecrets(text).text.slice(0, 200_000));
      report.push({ input: url, status: `ingested (${text.length} chars)` });
    } catch (e) {
      sources.push({ id, kind: "link", title: url, uri: url, status: `fetch_failed: ${e.message}` });
      report.push({ input: url, status: `fetch_failed: ${e.message}` });
    }
  }
  // Named (non-URL, non-file) knowledge sources are recorded as research targets, not fabricated content.
  for (const name of (fg.knowledge_sources ?? []).filter((s) => !isUrl(s))) {
    sources.push({ id: `named-${slugify(name)}`, kind: "link", title: name, status: "pending (named source; connect or upload it)" });
  }
  return { knowledge: { sources, chunks }, files, report };
}

// ---------------- covenant (agent-infrastructure-template v1.0) ----------------
export function covenantMd(intake, cfg, skills) {
  const req = intake.requester ?? {};
  const job = intake.job ?? {};
  return `# Agent Covenant — \`${cfg.slug}\`
> Generated by create-agent from agent.yaml (PAL intake). Format: diamitani/agent-infrastructure-template v1.0.

# Instructions

## Overview
- **Name:** \`${cfg.slug}\`
- **Function:** ${cfg.description}
- **Objective:** ${job.outcome ?? ""}
- **Core User:** ${req.role ?? ""} (${req.name ?? ""})
- **Stakeholders:** approver ${intake.approval_gates?.approver ?? req.approver ?? ""}
- **Intended Outputs:** ${job.outcome ?? ""}
- **Jobs to be Done:** When ${job.situation ?? "___"}, I want ${job.motivation ?? "___"}, so I can ${job.outcome ?? "___"}

## Capabilities
- **Workflow Steps:** 10-step runtime (Intake → Compile → Store → Extract → Assess → Enhance → Plan → Build → Test → Submit), mapped onto the PalAgent run loop (see README).
- **Guardrails:** ${(job.non_goals ?? []).join("; ") || "none listed"}; approval before sends/CRM writes; no fronted spend (BYOK or prepaid credits only).

## Tools
- **Functions:** load_skill, search_knowledge, remember, list_connections, composio_execute (approval-gated)
- **MCPs / Toolkits:** ${cfg.composio.toolkits.join(", ") || "none"}
- **Skills:** ${skills.length} seeded (${skills.slice(0, 8).map((s) => s.slug).join(", ")}${skills.length > 8 ? ", …" : ""})
- **LLM API / Gateway:** BYOK (customer key, ${cfg.billing.byok_discount_pct}% off) or prepaid credits via an OpenAI-compatible gateway with a hard-stop ledger

## Knowledge Base
- **Reference Files:** seed-files/ → R2 \`seed/\`; chunks in the agent's SQLite (apps/agent/src/seed/knowledge.json)
- **Agent RAG:** keyword/BM25 retrieval in the Durable Object (swap for Vectorize when needed)

## State
- **Per-workspace state:** Cloudflare Durable Object SQLite (instructions versions, skills, memory, runs, run_steps, approvals, schedules)
- **Business data:** Supabase (orgs, memberships, licenses, seats, discount_codes, credit_ledger, usage_events)
- **Files:** Cloudflare R2, license-gated signed URLs

## Runtime
Runs on every chat message, webhook, or schedule (${cfg.schedules.length} configured). Every run stores a PAL manifest + full trace.

## Sign-off
- [ ] Persona/instructions reviewed in Studio
- [ ] Approval rules reviewed
- [ ] Billing mode verified (BYOK / credits) — no platform-fronted spend
`;
}

// ---------------- scaffold ----------------
function copyTree(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (SKIP.has(e.name) || e.name.endsWith(".tfvars") && e.name !== "terraform.tfvars.example") continue;
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyTree(s, d);
    else fs.copyFileSync(s, d);
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}

export async function build(args, log = console.log) {
  if (!args.from) throw new Error("--from agent.yaml is required");
  const specPath = path.resolve(args.from);
  const baseDir = path.dirname(specPath);
  const spec = loadSpec(specPath);
  const { intake, backend } = splitSpec(spec);

  // 1. PAL validation (same contract as pal-agent-builder)
  const v = PAL.validateIntake(intake);
  if (!v.valid) throw new Error(`PAL intake invalid:\n  - ${v.errors.join("\n  - ")}`);

  // 2. PAL package
  const pkg = PAL.generatePackage(intake);
  const manifest = pkg.manifest;
  const slug = manifest.agent_id;
  const soulMd = pkg.files[`${slug}/soul.md`];
  const cfg = compileConfig(intake, backend, manifest, soulMd);
  const { skills, report: skillReport } = await loadSkills(backend.skills, baseDir, args);
  const { knowledge, files, report: inputReport } = await ingestInputs(intake, backend, baseDir, args);
  const out = path.resolve(args.out ?? path.join(process.cwd(), slug));

  const plan = {
    agent: { slug, name: cfg.name, out },
    pal: { manifest_tools: manifest.tool_permission_matrix.length, package_files: Object.keys(pkg.files).length, redactions: pkg.redactions },
    skills: skills.length,
    knowledge: { sources: knowledge.sources.length, chunks: knowledge.chunks.length, seed_files: files.length },
    composio_toolkits: cfg.composio.toolkits,
    approval_rules: cfg.approvals.rules.length,
    tiers: cfg.billing.tiers.map((t) => t.name),
    skill_sources: skillReport,
    inputs: inputReport,
  };

  if (args.dryRun) {
    log(JSON.stringify({ dry_run: true, ...plan }, null, 2));
    return { plan, written: false };
  }

  if (fs.existsSync(out) && fs.readdirSync(out).length && !args.force) throw new Error(`${out} is not empty (use --force)`);
  // 3. template copy
  for (const d of COPY_DIRS) copyTree(path.join(TEMPLATE_ROOT, d), path.join(out, d));
  for (const f of COPY_FILES) if (fs.existsSync(path.join(TEMPLATE_ROOT, f))) fs.copyFileSync(path.join(TEMPLATE_ROOT, f), path.join(out, f));

  // 4. PAL package + covenant + spec
  for (const [p, content] of Object.entries(pkg.files)) {
    const rel = p.slice(slug.length + 1);
    const dst = path.join(out, "agent", "pal", rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, content);
  }
  fs.writeFileSync(path.join(out, "agent", "covenant.md"), covenantMd(intake, cfg, skills));
  fs.writeFileSync(path.join(out, "agent.yaml"), PAL.redactSecrets(fs.readFileSync(specPath, "utf8")).text);

  // 5. seeds
  const seedDir = path.join(out, "apps", "agent", "src", "seed");
  writeJson(path.join(seedDir, "agent.config.json"), cfg);
  writeJson(path.join(seedDir, "skills.json"), { skills });
  writeJson(path.join(seedDir, "knowledge.json"), knowledge);
  writeJson(path.join(out, "apps", "studio", "src", "generated", "agent.json"), {
    slug, name: cfg.name, description: cfg.description, greeting: cfg.persona.greeting,
    byok_discount_pct: cfg.billing.byok_discount_pct, tiers: cfg.billing.tiers, credits_enabled: cfg.billing.credits.enabled,
    composio_toolkits: cfg.composio.toolkits,
  });
  if (files.length) {
    const fdir = path.join(out, "seed-files");
    fs.mkdirSync(fdir, { recursive: true });
    for (const f of files) fs.copyFileSync(f.abs, path.join(fdir, f.name));
    writeJson(path.join(fdir, "manifest.json"), files.map(({ abs, ...rest }) => rest));
  }

  // 6. slug rewrites (worker name, R2 bucket, studio package, terraform)
  const wr = path.join(out, "apps", "agent", "wrangler.jsonc");
  fs.writeFileSync(wr, fs.readFileSync(wr, "utf8").replace(/"pal-agent(-files)?"/g, (_m, sfx) => `"${slug}${sfx ? "-files" : "-agent"}"`).replace(/"AGENT_SLUG": "[^"]*"/, `"AGENT_SLUG": "${slug}"`));
  const sp = path.join(out, "apps", "studio", "package.json");
  if (fs.existsSync(sp)) { const j = JSON.parse(fs.readFileSync(sp, "utf8")); j.name = `${slug}-studio`; writeJson(sp, j); }
  const rp = path.join(out, "package.json");
  { const j = JSON.parse(fs.readFileSync(rp, "utf8")); j.name = slug; j.description = cfg.description; writeJson(rp, j); }
  fs.writeFileSync(path.join(out, "infra", "terraform", "agent.auto.tfvars"), `# Non-secret. Generated by create-agent.\nagent_slug = "${slug}"\n`);
  fs.writeFileSync(path.join(out, "PAL_BUILD_REPORT.md"), `# PAL build report — ${cfg.name}\n\nGenerated ${new Date().toISOString()} from \`agent.yaml\`.\n\n\`\`\`json\n${JSON.stringify(plan, null, 2)}\n\`\`\`\n\nNext: see README.md → "Provision".\n`);

  log(JSON.stringify({ written: true, ...plan }, null, 2));
  return { plan, written: true };
}

export async function main(argv) {
  const args = parseArgs(argv);
  if (args.help || !args.from) { console.log(HELP); return; }
  await build(args);
}
