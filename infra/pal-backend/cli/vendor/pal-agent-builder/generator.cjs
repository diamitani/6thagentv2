/* ============================================================================
 * PAL Agent Builder — generator
 * Turns a completed PAL secure intake (per agent-intake.schema.json) into a
 * complete, runnable ROSTR agent package (soul.md, manifest.json, skills/,
 * mcp/, functions/, memory/, knowledge_base/, BUILD_PROMPT.md, README.md).
 *
 * Pure, dependency-free JavaScript. Runs in the browser (window.PALBuilder)
 * and under Node (module.exports) so the same code path is unit-testable.
 * ==========================================================================*/

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PALBuilder = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* ------------------------------------------------------------------ *
   * Small utilities
   * ------------------------------------------------------------------ */

  const STOPWORDS = new Set([
    "a", "an", "the", "i", "we", "you", "they", "want", "to", "build", "make",
    "create", "an", "that", "which", "for", "and", "of", "in", "on", "with",
    "agent", "our", "this", "my", "me", "who", "what", "when", "will", "can",
    "is", "be", "are", "was", "were", "it", "its", "as", "at", "by", "not",
    "no", "do", "does", "have", "has", "had", "about", "into", "over", "after",
    "before", "under", "so", "if", "or", "there", "here", "how", "why",
    "should", "could", "would", "please", "help", "need", "one", "get",
  ]);

  function slugify(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .split(/\s+/)
      .filter(Boolean)
      .filter((w) => !STOPWORDS.has(w))
      .slice(0, 6)
      .join("-");
  }

  function isoNow() {
    return new Date().toISOString();
  }

  function titleCase(s) {
    return String(s || "").replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function indent(block, spaces) {
    const pad = " ".repeat(spaces || 2);
    return String(block)
      .split("\n")
      .map((l) => (l.length ? pad + l : l))
      .join("\n");
  }

  /* ------------------------------------------------------------------ *
   * Secret redaction (intake-security.skill.md, rule 1)
   * ------------------------------------------------------------------ */

  const SECRET_PATTERNS = [
    { re: /\b(sk-[a-zA-Z0-9]{20,})\b/g, label: "OpenAI key" },
    { re: /\b(sk-ant-[a-zA-Z0-9_-]{20,})\b/g, label: "Anthropic key" },
    { re: /\b(ghp_[a-zA-Z0-9]{30,})\b/g, label: "GitHub PAT" },
    { re: /\b(AKIA[0-9A-Z]{16})\b/g, label: "AWS access key" },
    { re: /\b(eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g, label: "JWT" },
    { re: /\b(xox[baprs]-[a-zA-Z0-9-]{10,})\b/g, label: "Slack token" },
    { re: /\b(Bearer\s+[a-zA-Z0-9._-]{20,})\b/g, label: "Bearer token" },
    { re: /\b([a-zA-Z0-9]{32,})\b/g, label: "long token" },
  ];

  const REDACTED = "[REDACTED — provide via env var instead]";

  function redactSecrets(text) {
    let out = String(text || "");
    let redacted = false;
    for (const p of SECRET_PATTERNS) {
      out = out.replace(p.re, () => {
        redacted = true;
        return REDACTED;
      });
    }
    return { text: out, redacted };
  }

  /* ------------------------------------------------------------------ *
   * Schema validation (agent-intake.schema.json)
   * ------------------------------------------------------------------ */

  const REQUIRED_TOP = [
    "project_id", "requester", "classification", "job", "tools_needed",
    "oauth_credentials", "approval_gates", "deploy",
  ];

  function validateIntake(intake) {
    const errors = [];
    if (!intake) return { valid: false, errors: ["intake is empty"] };

    for (const key of REQUIRED_TOP) {
      if (intake[key] == null) errors.push(`missing required field: ${key}`);
    }

    const req = intake.requester || {};
    for (const k of ["name", "role", "goal_statement", "approver"]) {
      if (!req[k]) errors.push(`requester.${k} is required`);
    }

    const cls = intake.classification || {};
    for (const k of ["category", "type", "risk_class", "data_sensitivity", "autonomy_level"]) {
      if (!cls[k]) errors.push(`classification.${k} is required`);
    }

    const job = intake.job || {};
    for (const k of ["trigger", "success_metric"]) {
      if (!job[k]) errors.push(`job.${k} is required`);
    }

    const deploy = intake.deploy || {};
    for (const k of ["target", "retention"]) {
      if (!deploy[k]) errors.push(`deploy.${k} is required`);
    }

    const oc = intake.oauth_credentials || {};
    if (oc.no_secrets_acknowledged !== true) {
      errors.push("oauth_credentials.no_secrets_acknowledged must be true to proceed");
    }

    // A high-risk classification without an approver blocks the build (gate behavior #3).
    const SENSITIVE = new Set(["PII", "financial", "health", "credentials"]);
    if (
      (cls.risk_class === "high" || SENSITIVE.has(cls.data_sensitivity)) &&
      !(intake.approval_gates && intake.approval_gates.approver)
    ) {
      errors.push("high-risk / sensitive build requires approval_gates.approver");
    }

    return { valid: errors.length === 0, errors };
  }

  /* ------------------------------------------------------------------ *
   * Risk posture + approval gates (intake-security.skill.md rules 2-5)
   * ------------------------------------------------------------------ */

  const SENSITIVE_DATA = new Set(["PII", "financial", "health", "credentials"]);
  const WRITE_VERBS = /(create|update|delete|send|post|publish|pay|write|write\/|invoke|trigger)/i;

  function isElevatedRisk(intake) {
    const c = intake.classification || {};
    return c.risk_class === "high" || SENSITIVE_DATA.has(c.data_sensitivity);
  }

  function computeGate(capability, access, intake) {
    const isWrite = /write|invoke/i.test(access || "");
    const auto = (intake.approval_gates && intake.approval_gates.auto_approved_actions) || [];
    const autoMatch = auto.some((a) => capability.toLowerCase().includes(String(a).toLowerCase()));
    const destructive = /(delete|drop|destroy|bulk|purge|force|overwrite|production deploy)/i.test(capability);

    if (isElevatedRisk(intake)) {
      if (destructive) return "elevated-approval";
      if (isWrite) return "require-approval";
      return "none";
    }
    if (destructive) return "elevated-approval";
    if (isWrite) return autoMatch ? "none" : "require-approval";
    return "none";
  }

  /* ------------------------------------------------------------------ *
   * Connector mapping
   * ------------------------------------------------------------------ */

  const CONNECTOR_ALIASES = {
    notion: "notion_mcp", github: "github_mcp", supabase: "supabase_mcp",
    n8n: "n8n_mcp", make: "n8n_mcp", rostr: "rostr_hub_mcp", hub: "rostr_hub_mcp",
    "rostr hub": "rostr_hub_mcp", openai: "openai_mcp", anthropic: "anthropic_mcp",
    ollama: "ollama_local", model: "model_execution",
  };

  function connectorFor(provider) {
    const key = String(provider || "").toLowerCase().trim();
    if (!key) return "unassigned";
    return CONNECTOR_ALIASES[key] || key.replace(/[^a-z0-9]/g, "_") + "_mcp";
  }

  function slugForProvider(provider) {
    const key = String(provider || "").toLowerCase().trim();
    if (!key) return null;
    const m = { notion: "notion", github: "github", supabase: "supabase", n8n: "n8n", make: "n8n", rostr: "rostr_hub", hub: "rostr_hub", "rostr hub": "rostr_hub" };
    return m[key] || null;
  }

  /* ------------------------------------------------------------------ *
   * Intake -> package pieces
   * ------------------------------------------------------------------ */

  function deriveSlug(intake) {
    if (intake.agent_slug) return slugify(intake.agent_slug);
    const goal = intake.requester && intake.requester.goal_statement;
    const s = slugify(goal);
    return s || "rostr-agent";
  }

  function buildToolMatrix(intake) {
    const tools = intake.tools_needed || [];
    return tools.map((t) => {
      const capability = t.capability || "unnamed capability";
      const access = t.access || (WRITE_VERBS.test(capability) ? "write" : "read");
      const provider = t.suggested_provider || "";
      return {
        logical_tool: capability,
        concrete_binding: connectorFor(provider),
        suggested_provider: provider,
        access,
        auth_mode: "API key",
        denied_by_default: ["destructive/bulk operations", "production overwrite"],
        approval_gate: computeGate(capability, access, intake),
        requires_new_connector: !!t.requires_new_connector,
      };
    });
  }

  function buildManifest(intake) {
    const slug = deriveSlug(intake);
    return {
      artifact_type: "agent-manifest",
      agent_id: slug,
      project_id: intake.project_id || "<project_id>",
      version: "v1",
      status: "draft",
      deploy_targets: [intake.deploy ? intake.deploy.target : "download"],
      tool_permission_matrix: buildToolMatrix(intake),
      function_contracts: FUNCTION_CONTRACTS,
    };
  }

  /* ------------------------------------------------------------------ *
   * soul.md
   * ------------------------------------------------------------------ */

  function buildSoulMd(intake) {
    const slug = deriveSlug(intake);
    const req = intake.requester || {};
    const job = intake.job || {};
    const cls = intake.classification || {};
    const matrix = buildToolMatrix(intake);
    const writes = matrix.filter((r) => /write|invoke/i.test(r.access)).map((r) => `- ${r.logical_tool} (${r.concrete_binding})`);
    const reads = matrix.filter((r) => !/write|invoke/i.test(r.access)).map((r) => `- ${r.logical_tool} (${r.concrete_binding})`);
    const nonGoals = (job.non_goals || []).map((g) => `- ${g}`).join("\n") || "- (none listed)";

    return `# Agent Soul — ${titleCase(slug.replace(/-/g, " "))}

\`\`\`yaml
artifact_type: agent-soul
agent_id: ${slug}
project_id: ${intake.project_id || "<project_id>"}
version: v1
status: draft
owner_agent: pal-agent-builder
approval_state: not_required
created_at: ${isoNow()}
\`\`\`

## Identity
You are **${titleCase(slug.replace(/-/g, " "))}**, a ROSTR agent generated from instruction-pack \`${slug}\`. ${req.goal_statement || ""}

## Mission
${job.outcome || req.goal_statement || "Fulfill the assigned responsibility within approved scope."}

## Control model
You sit downstream of the ROSTR Orchestrator in the PAL pipeline. You receive an approved \`instruction-pack\`; you do not invent scope. Route unresolved factual/technical questions to RAG-DAL — never guess integration details.

- **Risk class:** ${cls.risk_class || "low"}
- **Data sensitivity:** ${cls.data_sensitivity || "none"}
- **Autonomy:** ${cls.autonomy_level || "human-in-the-loop"}

## Procedure
${(matrix.length ? matrix : [{ logical_tool: "execute assigned responsibility" }])
    .map((r, i) => `${i + 1}. **${r.logical_tool}** — via \`${r.concrete_binding}\` (${r.access}, ${r.approval_gate}).`)
    .join("\n")}

## Trigger
${job.trigger || "manual invocation by the orchestrator"}

## Inputs
- Approved \`instruction-pack\` and \`intent-spec\`.
- Evidence ledger facts from RAG-DAL (Tier 1/2 only for material claims).

## Outputs
${job.success_metric ? `- ${job.success_metric}` : "- Documented, verified completion of the assigned responsibility."}

## Allowed tools
${writes.length ? writes.join("\n") : "- (no write/invoke tools declared)"}

## Read tools
${reads.length ? reads.join("\n") : "- (no read-only tools declared)"}

## Denied tools
- Any financial transaction tool unless explicitly granted.
- Any external communication tool without an approval gate.
- Direct production deployment without an elevated-approval gate.

## Non-goals
${nonGoals}

## Memory namespace
\`${intake.deploy && intake.deploy.memory_namespace ? intake.deploy.memory_namespace : "agents/{project_id}/" + slug}\`

## Evaluation
- Does the agent complete one demonstrable action end-to-end ("first milestone")?
- Does every tool referenced here have a matching row in \`manifest.json\`?
- Is scope identical to the approved \`instruction-pack\` (no silent expansion)?
- Are secrets referenced only as \`ENV:VAR_NAME\`?
`;
  }

  /* ------------------------------------------------------------------ *
   * BUILD_PROMPT.md
   * ------------------------------------------------------------------ */

  function buildBuildPromptMd(intake) {
    const slug = deriveSlug(intake);
    const deploy = intake.deploy || {};
    const oc = intake.oauth_credentials || {};
    const entries = oc.entries || [];
    const matrix = buildToolMatrix(intake);
    const newConnectors = matrix.filter((r) => r.requires_new_connector);

    // Collect env vars: one per oauth entry, plus core.
    const envSet = new Set([
      "ROSTR_HUB_URL", "ROSTR_HUB_API_KEY",
    ]);
    const oauthLines = entries.map((e) => {
      const v = (e.env_var || "").replace(/^ENV:/, "");
      if (v) envSet.add(v);
      return `# ${e.tool} (${e.auth_mode || "API key"} — owned by ${e.owner || "unspecified"})\n${v || "PROVIDER_API_KEY"}=`;
    }).join("\n\n");

    const envBlock = Array.from(envSet).map((v) => `${v}=`).join("\n");
    const connectorNote = newConnectors.length
      ? `\n## 2. New connectors required\n${newConnectors.map((r) => `- \`${r.logical_tool}\` → \`${r.concrete_binding}\` — NOT yet connected in this workspace; set up the provider and grant the minimal scope before first run.`).join("\n")}`
      : "";

    return `# Master Build Prompt — ${titleCase(slug.replace(/-/g, " "))} Setup

Paste this once into your harness (Claude, GPT, or a local runner) or run it as the first step of the ROSTR Agents-tab install wizard. It wires the generated agent's tools, APIs, and OAuth before first run.

## 1. Deploy target
\`${deploy.target || "download"}\`

${connectorNote}

## ${connectorNote ? "3" : "2"}. Set required environment variables
Copy this block into your \`.env\` and fill in real values — never paste secrets into chat:

\`\`\`
${envBlock}
${oauthLines ? "\n" + oauthLines : ""}
# Model execution
OPENAI_API_KEY=
ANTHROPIC_API_KEY=
OLLAMA_HOST=http://localhost:11434
\`\`\`

## ${connectorNote ? "4" : "3"}. Complete OAuth flows
For each connector marked \`auth_mode: OAuth2\` in \`manifest.json\`:
1. Open the provider's developer console (Notion integrations page, GitHub OAuth apps, etc.).
2. Create an OAuth app scoped to only the capabilities listed in the tool-permission matrix — do not grant broader scopes.
3. Store the resulting token in the matching \`ENV:\` variable above. Do not commit it to version control.

## ${connectorNote ? "5" : "4"}. Register the agent
- **Cloud**: call \`RostrHubMCP.register_agent(project_id, agent_slug, manifest)\` from \`mcp/mcp_connectors.py\`.
- **Download**: unzip \`/${slug}/\`, \`pip install -r requirements.txt\` (urllib only — no external deps required by default), then load \`soul.md\` as the system prompt in your harness and register \`functions/*.py\` as callable tools.

## ${connectorNote ? "6" : "5"}. Verify before go-live
- [ ] Every tool in \`soul.md\` has a matching row in \`manifest.json\`'s tool-permission matrix.
- [ ] Every function script's docstring matches its \`manifest.json\` parameter schema.
- [ ] No secret values appear anywhere — only \`ENV:\` references.
- [ ] Approval gates are present on every write/communication/financial tool.
- [ ] The agent can complete one demonstrable action end-to-end (its "first milestone").

## ${connectorNote ? "7" : "6"}. Rollback
If verification fails, do not activate the cloud registration or distribute the download. Return the package to the PAL Agent Builder with the specific failed checklist item; it will patch only the failing section rather than regenerating the whole package.
`;
  }

  /* ------------------------------------------------------------------ *
   * README.md
   * ------------------------------------------------------------------ */

  function buildReadmeMd(intake) {
    const slug = deriveSlug(intake);
    const req = intake.requester || {};
    const cls = intake.classification || {};
    const deploy = intake.deploy || {};
    return `# ${titleCase(slug.replace(/-/g, " "))}

A ROSTR agent generated by the PAL Agent Builder. ${req.goal_statement || ""}

## Classification
| Field | Value |
|---|---|
| Category | \`${cls.category || "other"}\` |
| Type | \`${cls.type || "read-only"}\` |
| Risk class | \`${cls.risk_class || "low"}\` |
| Data sensitivity | \`${cls.data_sensitivity || "none"}\` |
| Autonomy | \`${cls.autonomy_level || "human-in-the-loop"}\` |

## Package layout
\`\`\`
/${slug}/
  soul.md
  manifest.json
  BUILD_PROMPT.md
  README.md
  skills/*.skill.md
  mcp/*_mcp.py
  functions/*.py
  memory/memory-schema.md
  knowledge_base/kb-index.md
\`\`\`

## Run it
- **Cloud**: register via \`RostrHubMCP.register_agent()\` (see \`BUILD_PROMPT.md\`).
- **Download**: unzip, \`pip install -r requirements.txt\` (urllib only), load \`soul.md\` as the system prompt and register \`functions/*.py\` as callable tools.

## Deploy target
\`${deploy.target || "download"}\`
`;
  }

  /* ------------------------------------------------------------------ *
   * memory/memory-schema.md
   * ------------------------------------------------------------------ */

  function buildMemorySchemaMd(intake) {
    const slug = deriveSlug(intake);
    const deploy = intake.deploy || {};
    const ns = deploy.memory_namespace || `agents/{project_id}/${slug}`;
    const never = (deploy.never_store || []).map((x) => `- ${x}`).join("\n") || "- (none beyond the defaults below)";
    return `# Memory Schema

## Namespace
\`${ns}\`

## Retention
${deploy.retention || "run-scoped"} — promote to durable only on explicit approval.

## Contents (may store)
- IDs, preferences, decisions, artifact pointers.

## Never store
- Secrets (referenced as \`ENV:VAR_NAME\`, never as values).
- Raw chain-of-thought.
- Raw PII beyond declared scope.
${never}

## Read/write scope
- Written by: this agent only.
- Read by: the parent orchestrator and Quality Evaluator.

## Redaction
Secrets are referenced as \`ENV:VAR_NAME\`, never stored as values.
`;
  }

  /* ------------------------------------------------------------------ *
   * knowledge_base/kb-index.md
   * ------------------------------------------------------------------ */

  function buildKbIndexMd(intake) {
    const slug = deriveSlug(intake);
    const fg = intake.file_gathering || {};
    const research = (fg.research_targets || []).map((r) => `- [ ] ${r}`).join("\n") || "- (none declared)";
    const sources = (fg.knowledge_sources || []).map((s) => `- ${s}`).join("\n") || "- (none declared)";
    return `# Knowledge Base Index — ${titleCase(slug.replace(/-/g, " "))}

RAG-DAL sourced facts this agent may rely on, with provenance. Only Tier 1/2 sources for material claims.

## Declared knowledge sources
${sources}

## Research targets (unverified → route to RAG-DAL before use)
${research}

## Freshness requirement
\`${fg.freshness || "stable-reference"}\`

## Provenance rules
- Every fact below carries a source URL, tier (1|2|3), credibility score, and retrieval date.
- No fact is asserted without at least two Tier 1/2 corroborating sources for material claims.
`;
  }

  /* ------------------------------------------------------------------ *
   * skills/ — the ROSTR procedure kit shipped with every generated agent
   * ------------------------------------------------------------------ */

  function buildSkills(intake) {
    return {
      ["skills/intent-extraction.skill.md"]: SKILL_INTENT_EXTRACTION,
      ["skills/tool-mapping.skill.md"]: SKILL_TOOL_MAPPING,
      ["skills/directory-scaffolding.skill.md"]: SKILL_DIRECTORY_SCAFFOLDING,
      ["skills/prompt-compilation.skill.md"]: SKILL_PROMPT_COMPILATION,
      ["skills/memory-architecture.skill.md"]: SKILL_MEMORY_ARCHITECTURE,
      ["skills/intake-security.skill.md"]: SKILL_INTAKE_SECURITY,
    };
  }

  /* ------------------------------------------------------------------ *
   * mcp/mcp_connectors.py — filtered to the providers actually used
   * ------------------------------------------------------------------ */

  function providerSlugOf(row) {
    let key = String(row.suggested_provider || row.concrete_binding || "").toLowerCase().trim();
    if (!key) return null;
    // Strip a trailing "_mcp" / "_local" suffix so "notion_mcp" → "notion".
    key = key.replace(/_(mcp|local)$/, "");
    const m = { notion: "notion", github: "github", supabase: "supabase", n8n: "n8n", make: "n8n", rostr: "rostr_hub", hub: "rostr_hub", "rostr hub": "rostr_hub" };
    return m[key] || null;
  }

  function buildMcp(intake) {
    const matrix = buildToolMatrix(intake);
    const providers = new Set(["rostr_hub"]);
    matrix.forEach((r) => {
      const p = providerSlugOf(r);
      if (p) providers.add(p);
    });

    const header = MCP_HEADER;
    const classes = [];
    const registry = [];
    const wanted = [];
    if (providers.has("rostr_hub")) { wanted.push("rostr_hub"); }
    if (providers.has("notion")) wanted.push("notion");
    if (providers.has("github")) wanted.push("github");
    if (providers.has("supabase")) wanted.push("supabase");
    if (providers.has("n8n")) wanted.push("n8n");

    for (const p of wanted) {
      classes.push(MCP_CLASSES[p]);
      registry.push(`    "${p}": ${MCP_CLASS_NAMES[p]},`);
    }

    return header + "\n\n" +
      (wanted.length === 0 ? "# (no connectors selected)\n" : classes.join("\n\n")) +
      "\n\nCONNECTOR_REGISTRY = {\n" + registry.join("\n") + "\n}\n";
  }

  /* ------------------------------------------------------------------ *
   * functions/agent_functions.py — the 8 callable function contracts
   * ------------------------------------------------------------------ */

  function buildFunctions() {
    return { "functions/agent_functions.py": FUNCTIONS_PY };
  }

  /* ------------------------------------------------------------------ *
   * Top-level: intake -> { slug, files: { path: content } }
   * ------------------------------------------------------------------ */

  function generatePackage(intake) {
    const slug = deriveSlug(intake);
    const prefix = `${slug}/`;
    const files = {};

    files[prefix + "soul.md"] = buildSoulMd(intake);
    files[prefix + "manifest.json"] = JSON.stringify(buildManifest(intake), null, 2);
    files[prefix + "BUILD_PROMPT.md"] = buildBuildPromptMd(intake);
    files[prefix + "README.md"] = buildReadmeMd(intake);
    files[prefix + "memory/memory-schema.md"] = buildMemorySchemaMd(intake);
    files[prefix + "knowledge_base/kb-index.md"] = buildKbIndexMd(intake);

    const skills = buildSkills(intake);
    for (const k of Object.keys(skills)) files[prefix + k] = skills[k];

    const mcp = buildMcp(intake);
    files[prefix + "mcp/mcp_connectors.py"] = mcp;

    const fns = buildFunctions();
    for (const k of Object.keys(fns)) files[prefix + k] = fns[k];

    // Redaction sweep: no secret may survive into any artifact.
    const redactions = [];
    for (const path of Object.keys(files)) {
      const r = redactSecrets(files[path]);
      if (r.redacted) redactions.push(path);
      files[path] = r.text;
    }

    return { slug, files, redactions, manifest: buildManifest(intake) };
  }

  /* =========================================================================
   * FUNCTION CONTRACTS (verbatim from manifest.json)
   * ========================================================================= */

  const FUNCTION_CONTRACTS = [
    { name: "build_soul_from_user_input", description: "Converts raw intent into a structured soul.md.", parameters: { intent_text: "string", instruction_pack_ref: "string", deploy_target: "string (cloud|download|both)" }, returns: "soul_md: string" },
    { name: "revise_existing_soul", description: "Updates a soul.md based on changed conditions.", parameters: { existing_soul_md: "string", change_request: "string" }, returns: "revised_soul_md: string, changelog_entry: string" },
    { name: "create_child_agent_souls", description: "Generates child souls from a master soul.", parameters: { master_soul_md: "string", child_roles: "array<string>" }, returns: "child_souls: array<{slug: string, soul_md: string}>" },
    { name: "map_tools_and_permissions", description: "Produces a tool-permission matrix for an agent.", parameters: { responsibilities: "array<string>", available_connectors: "array<string>" }, returns: "tool_permission_matrix: array<object>" },
    { name: "generate_orchestration_policy", description: "Writes routing and handoff logic between agents.", parameters: { agent_slugs: "array<string>", pipeline_order: "array<string>" }, returns: "orchestration_policy_md: string" },
    { name: "generate_memory_schema", description: "Defines namespace and memory rules for an agent.", parameters: { agent_slug: "string", parent_slug: "string (optional)" }, returns: "memory_schema_md: string" },
    { name: "write_custom_instructions", description: "Produces the agent-specific system prompt.", parameters: { soul_md: "string", harness: "string (claude|openai|ollama|generic)" }, returns: "system_prompt: string" },
    { name: "update_changelog", description: "Records version history and update rationale.", parameters: { agent_slug: "string", version: "string", rationale: "string" }, returns: "changelog_md: string" },
  ];

  /* =========================================================================
   * EMBEDDED TEMPLATES
   * ========================================================================= */

  const MCP_HEADER = '"""\nmcp/ connector stubs for the generated ROSTR agent.\nOne class per provider. Each reads auth from environment variables only\n(never hardcode secrets). Split this file per-provider when installing individually.\n"""\n\nimport os\nimport json\nimport urllib.request\n\n\nclass MCPAuthError(RuntimeError):\n    pass\n\n\ndef _require_env(var_name: str) -> str:\n    value = os.environ.get(var_name)\n    if not value:\n        raise MCPAuthError(f"Missing required environment variable: {var_name}")\n    return value';

  const MCP_CLASS_NAMES = {
    notion: "NotionMCP", github: "GitHubMCP", supabase: "SupabaseMCP",
    n8n: "N8nMCP", rostr_hub: "RostrHubMCP",
  };

  const MCP_CLASSES = {
    notion: `\nclass NotionMCP:\n    """Knowledge base and documentation storage."""\n\n    BASE_URL = "https://api.notion.com/v1"\n\n    def __init__(self):\n        self.token = _require_env("NOTION_API_KEY")\n\n    def create_page(self, parent_id: str, title: str, content_md: str) -> dict:\n        payload = {\n            "parent": {"page_id": parent_id},\n            "properties": {"title": [{"text": {"content": title}}]},\n            "children": [\n                {\n                    "object": "block",\n                    "type": "paragraph",\n                    "paragraph": {"rich_text": [{"text": {"content": content_md[:2000]}}]},\n                }\n            ],\n        }\n        return self._post("/pages", payload)\n\n    def _post(self, path: str, payload: dict) -> dict:\n        req = urllib.request.Request(\n            self.BASE_URL + path,\n            data=json.dumps(payload).encode(),\n            headers={\n                "Authorization": f"Bearer {self.token}",\n                "Notion-Version": "2022-06-28",\n                "Content-Type": "application/json",\n            },\n            method="POST",\n        )\n        with urllib.request.urlopen(req) as resp:\n            return json.loads(resp.read())`,
    github: `\nclass GitHubMCP:\n    """Soul file versioning and repository management."""\n\n    BASE_URL = "https://api.github.com"\n\n    def __init__(self):\n        self.token = _require_env("GITHUB_TOKEN")\n\n    def create_or_update_file(self, repo: str, path: str, content_b64: str,\n                               message: str, branch: str = "main", sha: str = None) -> dict:\n        payload = {"message": message, "content": content_b64, "branch": branch}\n        if sha:\n            payload["sha"] = sha\n        req = urllib.request.Request(\n            f"{self.BASE_URL}/repos/{repo}/contents/{path}",\n            data=json.dumps(payload).encode(),\n            headers={\n                "Authorization": f"token {self.token}",\n                "Content-Type": "application/json",\n            },\n            method="PUT",\n        )\n        with urllib.request.urlopen(req) as resp:\n            return json.loads(resp.read())`,
    supabase: `\nclass SupabaseMCP:\n    """Structured state and memory storage."""\n\n    def __init__(self):\n        self.url = _require_env("SUPABASE_URL")\n        self.key = _require_env("SUPABASE_SERVICE_KEY")\n\n    def upsert_row(self, table: str, row: dict) -> dict:\n        req = urllib.request.Request(\n            f"{self.url}/rest/v1/{table}",\n            data=json.dumps(row).encode(),\n            headers={\n                "apikey": self.key,\n                "Authorization": f"Bearer {self.key}",\n                "Content-Type": "application/json",\n                "Prefer": "resolution=merge-duplicates",\n            },\n            method="POST",\n        )\n        with urllib.request.urlopen(req) as resp:\n            return json.loads(resp.read()) if resp.length else {}`,
    n8n: `\nclass N8nMCP:\n    """Workflow orchestration and automation triggers."""\n\n    def __init__(self):\n        self.webhook_base = _require_env("N8N_WEBHOOK_BASE_URL")\n        self.api_key = os.environ.get("N8N_API_KEY", "")\n\n    def trigger_workflow(self, workflow_path: str, payload: dict) -> dict:\n        headers = {"Content-Type": "application/json"}\n        if self.api_key:\n            headers["X-N8N-API-KEY"] = self.api_key\n        req = urllib.request.Request(\n            f"{self.webhook_base}/{workflow_path}",\n            data=json.dumps(payload).encode(),\n            headers=headers,\n            method="POST",\n        )\n        with urllib.request.urlopen(req) as resp:\n            return json.loads(resp.read())`,
    rostr_hub: `\nclass RostrHubMCP:\n    """Primary persistence layer for agent state and run artifacts."""\n\n    def __init__(self):\n        self.url = _require_env("ROSTR_HUB_URL")\n        self.key = _require_env("ROSTR_HUB_API_KEY")\n\n    def register_agent(self, project_id: str, agent_slug: str, manifest: dict) -> dict:\n        payload = {"project_id": project_id, "agent_slug": agent_slug, "manifest": manifest}\n        req = urllib.request.Request(\n            f"{self.url}/agents/register",\n            data=json.dumps(payload).encode(),\n            headers={"Authorization": f"Bearer {self.key}", "Content-Type": "application/json"},\n            method="POST",\n        )\n        with urllib.request.urlopen(req) as resp:\n            return json.loads(resp.read())`,
  };

  const FUNCTIONS_PY = `"""
functions/ — function-calling scripts for the generated ROSTR agent.
Each function's docstring mirrors the JSON-schema parameters in manifest.json
so it can be registered directly with OpenAI/Anthropic function-calling or
exposed as an MCP tool list, with no edits.
"""

from dataclasses import dataclass, field
from typing import List, Dict, Optional
import datetime


@dataclass
class SoulSection:
    identity: str
    mission: str
    procedure: List[str]
    inputs: List[str]
    outputs: List[str]
    allowed_tools: List[str]
    denied_tools: List[str]
    memory_namespace: str
    evaluation: List[str]


def build_soul_from_user_input(intent_text: str, instruction_pack_ref: str,
                                deploy_target: str = "both") -> str:
    """
    Converts raw intent into a structured soul.md.

    Args:
        intent_text: Raw or lightly structured user intent.
        instruction_pack_ref: Pointer/ID to the approved instruction-pack artifact.
        deploy_target: 'cloud' | 'download' | 'both'.

    Returns:
        A soul.md string following the standard ROSTR agent-soul section order:
        Identity, Mission, Control model, Procedure, Inputs, Outputs,
        Allowed tools, Denied tools, Memory namespace, Evaluation.
    """
    role_line = intent_text.strip().split(".")[0]
    return (
        f"# Agent Soul — {role_line}\\n\\n"
        f"## Identity\\nYou are an agent generated from instruction-pack \`{instruction_pack_ref}\`.\\n\\n"
        f"## Mission\\n{intent_text.strip()}\\n\\n"
        f"## Deploy target\\n{deploy_target}\\n\\n"
        "## Allowed tools\\n- <populate via map_tools_and_permissions>\\n\\n"
        "## Denied tools\\n- <populate via map_tools_and_permissions>\\n\\n"
        "## Memory namespace\\n<populate via generate_memory_schema>\\n\\n"
        "## Evaluation\\n- <populate from NPAO acceptance criteria>\\n"
    )


def revise_existing_soul(existing_soul_md: str, change_request: str) -> Dict[str, str]:
    """
    Updates a soul.md based on changed conditions.

    Args:
        existing_soul_md: Current soul.md content.
        change_request: Description of what changed (new tool, new constraint, etc.).

    Returns:
        dict with 'revised_soul_md' and 'changelog_entry'.
    """
    timestamp = datetime.datetime.utcnow().isoformat() + "Z"
    revised = existing_soul_md + f"\\n\\n<!-- revised {timestamp}: {change_request} -->\\n"
    changelog_entry = f"- {timestamp}: {change_request}"
    return {"revised_soul_md": revised, "changelog_entry": changelog_entry}


def create_child_agent_souls(master_soul_md: str, child_roles: List[str]) -> List[Dict[str, str]]:
    """
    Generates child souls from a master soul.

    Args:
        master_soul_md: Parent agent's soul.md content, used for control-model inheritance.
        child_roles: List of role names to spin off as child agents.

    Returns:
        List of {'slug': str, 'soul_md': str} for each child.
    """
    children = []
    for role in child_roles:
        slug = role.lower().replace(" ", "-")
        soul_md = (
            f"# Agent Soul — {role}\\n\\n"
            "## Control model\\nReports to the parent orchestrator; reads only assigned "
            "upstream artifacts and writes only its declared output.\\n\\n"
            f"## Role\\n{role}\\n"
        )
        children.append({"slug": slug, "soul_md": soul_md})
    return children


def map_tools_and_permissions(responsibilities: List[str],
                               available_connectors: List[str]) -> List[Dict]:
    """
    Produces a tool-permission matrix for an agent.

    Args:
        responsibilities: List of responsibility strings extracted from intent.
        available_connectors: List of connector names available in this deployment.

    Returns:
        List of matrix rows: logical_tool, concrete_binding, access, auth_mode,
        denied_by_default, approval_gate.
    """
    matrix = []
    write_verbs = ("create", "update", "delete", "send", "post", "publish", "pay")
    for resp in responsibilities:
        is_write = any(v in resp.lower() for v in write_verbs)
        matrix.append({
            "logical_tool": resp,
            "concrete_binding": available_connectors[0] if available_connectors else "unassigned",
            "access": "write" if is_write else "read",
            "auth_mode": "OAuth2",
            "denied_by_default": ["destructive/bulk operations"],
            "approval_gate": "require-approval" if is_write else "none",
        })
    return matrix


def generate_orchestration_policy(agent_slugs: List[str], pipeline_order: List[str]) -> str:
    """
    Writes routing and handoff logic between agents.

    Args:
        agent_slugs: All agent slugs in this build.
        pipeline_order: Ordered list describing execution sequence.

    Returns:
        Markdown orchestration policy string.
    """
    steps = " → ".join(pipeline_order)
    agents_list = "\\n".join(f"- {slug}" for slug in agent_slugs)
    return (
        "# Orchestration Policy\\n\\n"
        f"## Pipeline order\\n{steps}\\n\\n"
        f"## Agents\\n{agents_list}\\n\\n"
        "## Handoff rule\\nEach agent reads only its declared upstream artifacts and "
        "writes only its declared output. No agent bypasses an approval gate.\\n"
    )


def generate_memory_schema(agent_slug: str, parent_slug: Optional[str] = None) -> str:
    """
    Defines namespace and memory rules for an agent.

    Args:
        agent_slug: The agent's slug.
        parent_slug: Optional parent agent slug for nested namespacing.

    Returns:
        Markdown memory-schema.md string.
    """
    namespace = (f"agents/{{project_id}}/{parent_slug}/{agent_slug}"
                 if parent_slug else f"agents/{{project_id}}/{agent_slug}")
    return (
        "# Memory Schema\\n\\n"
        f"## Namespace\\n\`{namespace}\`\\n\\n"
        "## Retention\\nRun-scoped by default; promote to durable only on explicit approval.\\n\\n"
        "## Contents\\nIDs, preferences, decisions, artifact pointers only.\\n\\n"
        "## Redaction\\nSecrets referenced as \`ENV:VAR_NAME\`, never stored as values.\\n"
    )


def write_custom_instructions(soul_md: str, harness: str = "generic") -> str:
    """
    Produces the agent-specific system prompt for a target harness.

    Args:
        soul_md: The agent's soul.md content.
        harness: 'claude' | 'openai' | 'ollama' | 'generic'.

    Returns:
        A system prompt string tailored to the harness's conventions.
    """
    prefix = {
        "claude": "You are operating inside a Claude-based agent harness.\\n\\n",
        "openai": "You are operating as an OpenAI function-calling agent.\\n\\n",
        "ollama": "You are operating as a local Ollama-hosted agent.\\n\\n",
        "generic": "",
    }.get(harness, "")
    return prefix + soul_md


def update_changelog(agent_slug: str, version: str, rationale: str) -> str:
    """
    Records version history and update rationale.

    Args:
        agent_slug: The agent's slug.
        version: New version tag (e.g., 'v2').
        rationale: Why this version was created.

    Returns:
        Markdown changelog entry.
    """
    timestamp = datetime.datetime.utcnow().isoformat() + "Z"
    return f"## {agent_slug} {version} — {timestamp}\\n{rationale}\\n"
`;

  /* ------------------------------------------------------------------ *
   * The 6 skill files (verbatim ROSTR procedure kit)
   * ------------------------------------------------------------------ */

  const SKILL_INTENT_EXTRACTION = `# Skill — Intent Extraction (for Agent Building)

Read the approved \`intent-spec\` and \`instruction-pack\`, not the raw intake, as source of truth for scope. Extract: the agent's single persistent responsibility, its trigger conditions, its input schema, its output schema, its risk class (\`read-only\`, \`write-internal\`, \`write-external\`, \`financial\`, \`communications\`), and its success metric.

Create an agent (a \`soul.md\`) only when the responsibility is persistent, autonomous, and has a stable input/output contract. If the behavior is a one-off reusable procedure instead, emit a \`skill.md\`, not a new agent — this mirrors the ROSTR rule that skills are procedures and agents are roles.

Flag any responsibility that implies a denied tool (financial transaction, unapproved external communication, production overwrite) as \`requires_elevated_approval\` rather than silently including it in the tool manifest.

Output: a one-paragraph role statement, input/output schema, risk class, and a list of open questions to route to RAG-DAL if any integration detail is unverified.
`;

  const SKILL_TOOL_MAPPING = `# Skill — Tool and Permission Mapping

For every responsibility identified in \`intent-extraction\`, map it to exactly one of: an MCP server, a REST/GraphQL API, a local function, or a model call. Prefer an existing MCP connector over a bespoke API integration when one is available.

For each mapping, produce a row in the tool-permission matrix:

| Field | Description |
|---|---|
| Logical tool | The named capability (e.g., "create Notion page") |
| Concrete binding | MCP server / API endpoint / function name |
| Access | \`read\`, \`write\`, \`read/write\` |
| Auth mode | \`OAuth2\`, \`API key\`, \`service account\`, \`none\` |
| Denied by default | Any adjacent capability explicitly excluded |
| Approval gate | \`none\`, \`require-approval\`, \`elevated-approval\` |

Rules:
- Default every write/destructive/financial/communication tool to \`require-approval\` unless the user explicitly pre-approved it in the \`instruction-pack\`.
- Never hardcode credentials; every auth field references an environment variable name only (e.g., \`ENV:NOTION_API_KEY\`).
- One logical tool may bind to multiple providers (e.g., "knowledge store" → Notion or Supabase) — list both and let \`BUILD_PROMPT.md\` resolve the choice at setup time.

Output: \`manifest.json\` tool-permission section plus a human-readable table for \`README.md\`.
`;

  const SKILL_DIRECTORY_SCAFFOLDING = `# Skill — Directory Scaffolding

Generate the standard agent directory for every new agent, regardless of domain, so any harness or the ROSTR Agents tab can ingest it identically:

\`\`\`
/{agent-slug}/
  soul.md
  manifest.json
  BUILD_PROMPT.md
  README.md
  skills/*.skill.md
  mcp/*_mcp.py
  functions/*.py
  memory/memory-schema.md
  knowledge_base/kb-index.md
\`\`\`

Naming rules:
- \`agent-slug\` is kebab-case, derived from the agent's role (e.g., \`music-royalty-tracker\`).
- Skill files are named \`<verb-noun>.skill.md\`.
- MCP scripts are named \`<provider>_mcp.py\` (e.g., \`notion_mcp.py\`, \`github_mcp.py\`).
- Function scripts are named after the function contract exactly as declared in \`manifest.json\` (e.g., \`create_child_agent_souls.py\`).

Every generated directory must be splittable into independently downloadable sections — \`soul.md\`, \`skills/\`, \`mcp/\`, \`functions/\`, \`manifest.json\`, \`BUILD_PROMPT.md\`, \`knowledge_base/\` — so a user can take a partial export (e.g., only the MCP scripts) without breaking the rest.

When targeting cloud deployment, additionally emit a \`deploy.json\` with the ROSTR Hub project_id, run_id, and agent registration payload so the Agents tab can create a folder/config entry automatically.
`;

  const SKILL_PROMPT_COMPILATION = `# Skill — Prompt and Script Compilation

Compile the approved \`instruction-pack\` into three concrete artifacts:

1. **\`soul.md\`** — Identity, mission, control model (who orchestrates this agent, who it may call), procedure (numbered steps), inputs, outputs, allowed/denied tools, memory namespace, and evaluation criteria. Use the same section order across every generated agent for consistency.
2. **MCP connector scripts (\`mcp/*.py\`)** — One stub per concrete tool binding from \`tool-mapping\`. Each stub: reads its auth from \`os.environ\`, exposes a typed function per capability, raises a clear error if the required env var is unset, and never logs secret values.
3. **Function-calling scripts (\`functions/*.py\`)** — One file per function contract in \`manifest.json\`. Each function has a docstring matching the JSON-schema \`parameters\` block exactly, so it can be registered with OpenAI/Anthropic function-calling or an MCP tool list without edits.

Write \`BUILD_PROMPT.md\` last: a single prompt a human or setup agent pastes into their harness once, listing every environment variable to set, every OAuth flow to complete, and the exact registration call for cloud vs. local install.

Never embed a working credential, only \`ENV:VAR_NAME\` placeholders and a link to where the user obtains that credential (e.g., the provider's developer console).
`;

  const SKILL_MEMORY_ARCHITECTURE = `# Skill — Memory Architecture

Assign every generated agent a namespace of the form \`agents/{project_id}/{agent_slug}\` (child agents nest under their parent: \`agents/{project_id}/{parent_slug}/{child_slug}\`).

For each namespace define:
- **Retention** — session-only, run-scoped, or durable across runs.
- **Contents** — what may be stored (IDs, preferences, decisions, artifact pointers) vs. what must never be stored (secrets, chain-of-thought, raw PII beyond declared scope).
- **Read/write scope** — which agents may read this namespace and which may write to it (mirrors the least-privilege rule).
- **Redaction rule** — how secrets are referenced (\`ENV:\` prefix) if they must be mentioned at all.

Output a \`memory/memory-schema.md\` file per agent with these four fields filled in, plus a one-line note on how the parent orchestrator (ROSTR Hub/State or Supabase) enforces the boundary.
`;

  const SKILL_INTAKE_SECURITY = `# Skill — Intake Security & Classification

**Use when:** processing a completed \`agent-intake\` artifact, before any tool mapping or script generation begins.

## Rules
1. **No secret ever enters an artifact.** Every credential field in the intake form must resolve to \`ENV:VAR_NAME\`. If a requester pastes a real key/token/password into any intake field, redact it immediately, replace it with \`[REDACTED — provide via env var instead]\`, and flag the run \`blocked\` until re-submitted.
2. **Classify before you map tools.** Use the classification (category, type, risk class, data sensitivity, autonomy level) to set default permission posture before \`tool-mapping.skill.md\` runs:
   - \`risk_class: high\` OR \`data_sensitivity\` in \`{PII, financial, health, credentials}\` → every write/communication/financial tool defaults to \`require-approval\`, and destructive actions default to \`elevated-approval\`.
   - \`risk_class: low\` and \`data_sensitivity: none\` → read-only tools may default to \`none\` gate; writes still default to \`require-approval\` unless the requester explicitly listed them under \`auto_approved_actions\`.
3. **File sensitivity gates ingestion.** Any file/source tagged \`confidential\` or \`regulated\` requires an approval record before RAG-DAL or any MCP reads its contents. Never summarize or excerpt a regulated file into a shared knowledge_base without that approval.
4. **Unknowns are never guessed.** Any field marked \`unknown — needs research\` routes to RAG-DAL as a \`research_target\`. Any field marked \`unknown — needs decision\` blocks the run at status \`needs-clarification\` — do not substitute a default silently.
5. **Scope minimization.** For each entry in \`oauth_credentials.entries\`, verify \`scopes\` lists the narrowest set that satisfies the matching \`tools_needed.capability\`. Reject (return to requester) any scope request broader than the stated capability.
6. **Traceable classification.** Record the classification decision and rationale in the run's \`decision_log\` so Quality Evaluator can audit that permission defaults matched the declared risk class — not the other way around.
7. **Versioning.** Treat every completed intake as an immutable input; if the requester changes classification or scope mid-build, create a new intake version rather than editing the original.

## Output
A \`classification-record\` with: resolved risk posture, default approval gates applied, list of redactions (if any) with reason, list of blocked/needs-research fields, and a pointer to the source \`agent-intake\` artifact version.
`;

  /* ------------------------------------------------------------------ *
   * Public API
   * ------------------------------------------------------------------ */

  return {
    slugify,
    deriveSlug,
    validateIntake,
    redactSecrets,
    computeGate,
    buildToolMatrix,
    buildManifest,
    buildSoulMd,
    buildBuildPromptMd,
    buildReadmeMd,
    buildMemorySchemaMd,
    buildKbIndexMd,
    buildSkills,
    buildMcp,
    buildFunctions,
    generatePackage,
    FUNCTION_CONTRACTS,
  };
});
