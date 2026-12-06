# agent.yaml reference

`agent.yaml` = **PAL intake** (the standard `pal-agent-builder` schema, validated with its own rules) plus one
extra top-level key, `backend:`. `create-agent` splits it: everything except `backend` is the intake; `backend`
configures the runtime. Validate with `node scripts/validate-agent-yaml.mjs agent.yaml`.

## PAL intake (all validated; missing required fields block the build)

```yaml
project_id: string              # required, groups agents (e.g. a company)
agent_slug: kebab-case          # 3-42 chars ^[a-z0-9][a-z0-9-]{1,40}[a-z0-9]$ ; names the Worker, R2 bucket, projects
requester:                      # required
  name: string                  # required
  role: string                  # required
  goal_statement: string        # required: "I want an agent that ..."
  approver: string              # required: the human who approves gated actions
classification:                 # all five required
  category: string              # e.g. support, sales-gtm
  type: string                  # e.g. read-only, write-external
  risk_class: low|medium|high   # high (or sensitive data) requires approval_gates.approver
  data_sensitivity: string      # e.g. public, internal, PII, financial, health, credentials
  autonomy_level: string        # e.g. autonomous, conditional-approval
job:
  trigger: string               # required: chat | schedule | chat + daily schedule | event ...
  success_metric: string        # required, measurable
  situation: string             # optional (JTBD: when ...)
  motivation: string            # optional (why)
  outcome: string               # optional (what good looks like)
  non_goals: [string]           # become "never do these" rules in the system prompt
file_gathering:
  files: [{ ref: ./path, sensitivity: public|internal|..., requires_approval: bool }]
  knowledge_sources: [https://..., "named source"]   # URLs are fetched; names that cannot be fetched are recorded as pending
  research_targets: [string]
  freshness: string             # e.g. must-be-current
tools_needed:                   # required (may be [])
  - { capability: string, suggested_provider: Gmail, access: read|write, already_connected: false }
oauth_credentials:              # required
  entries: [{ tool, auth_mode, scopes, owner, env_var: "ENV:NAME" }]   # references only, never values
  no_secrets_acknowledged: true # MUST be true
approval_gates:                 # required
  always_gate: [string]         # actions that always need human approval
  approver: string
  auto_approved_actions: [string]
deploy:                         # required
  target: cloud
  retention: session|durable
  memory_namespace: string      # optional
```

Derived gates: a `tools_needed` row with `access: write` (or a destructive capability) becomes a
`<TOOLKIT>_*` `require_approval` rule (Composio slug glob; provider name lowercased, non-alphanumerics removed).

## backend: block (default backend)

```yaml
backend:
  name: string
  description: string
  persona:
    system_prompt: string       # falls back to the PAL-generated soul.md
    greeting: string
  model: { default: gpt-4.1-mini, temperature: 0.2, max_steps: 10 }   # temperature 0-2, max_steps 1-50
  inputs:
    prompts: [{ title: string, text: string }]    # become knowledge entries (secrets redacted)
    files: [./path]                               # md/txt/csv/json/html/pdf ingested; also uploaded to R2
    links: [https://...]                          # fetched, HTML stripped, chunked
  skills:                       # each entry has exactly ONE of manifest | dir | path | url
    - { manifest: ./skills/skills.json }          # {skills:[{slug,name,description,body}]}
    - { dir: ./skills }                           # folders containing SKILL.md
    - { path: ./one/SKILL.md }
    - { url: https://.../SKILL.md }
  composio:
    toolkits: [gmail, hubspot]                    # extra toolkits beyond the ones derived from tools_needed
  approvals:
    default: require_approval                     # allow | require_approval | deny
    rules:                                        # first matching rule wins; globs on Composio tool slugs
      - { match: "*_SEARCH*", action: allow }
      - { match: "*_DELETE_*", action: deny, reason: "never deletes" }
  pal:
    required_inputs: [string]                     # facts the agent must have before it acts
    defaults: { key: value }
  billing:
    currency: usd
    byok_discount_pct: 50                         # 0-100 off the plan when the customer brings their own key
    credits:
      enabled: true|false
      max_run_cents: 75                           # hard-stop reservation per run (> 0 when enabled)
      price_per_mtok_cents: { input: 60, output: 240 }
      model: openai/gpt-4.1-mini
    tiers:                                        # seats_max: integer >= 1, or null for contact-sales
      - { id: founder, name: Founder, seats_max: 1, price_monthly: 99 }
      - { id: enterprise, name: Enterprise, seats_max: null, price_monthly: null, contact_sales: true }
  schedules:
    - { id: daily-digest, cron: "0 13 * * 1-5", prompt: "Prepare the digest. Draft only; do not post." }   # 5-field cron, UTC
```

## Rules the validator enforces
- PAL intake rules above (required fields, `no_secrets_acknowledged: true`, approver for high risk/sensitive data).
- `agent_slug` format; `skills` entries have exactly one source; rule actions are allow|require_approval|deny.
- Tier ids unique; `credits.max_run_cents > 0` when credits are enabled; cron has 5 fields.
- Anything that looks like an API key or token anywhere in the spec is an **error** (redacted secrets patterns from pal-agent-builder).
- Warnings: `approvals.default: allow`, `allow` rules on send/post/write/delete slugs, write tools without `always_gate`, missing persona.

## Money model (why `billing` looks like this)
BYOK keys are stored AES-GCM encrypted in the customer's own Durable Object. Credits are a Supabase ledger:
the customer pays first, then `topup_credits` runs (idempotent on payment reference), and each run reserves
`max_run_cents` before the model is called and settles the real cost after. No key and no balance means HTTP 402.
