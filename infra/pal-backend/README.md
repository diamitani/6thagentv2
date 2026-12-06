# PAL backend — default agent backend for 6thagent

Give it a **PAL intake** (`agent.yaml`: prompt, files, links, skills, tools, approvals, pricing) and one
command scaffolds a complete custom agent on the default stack:

| Layer | Where | What it holds |
|---|---|---|
| Studio / UI | **Vercel** (`apps/studio`, Next.js) | Instructions editor with versions, skills manager, knowledge, playground, run traces, approvals queue, billing & BYOK |
| Agent runtime | **Cloudflare Agents SDK** (`apps/agent`) | One Durable Object per workspace with SQLite: instruction versions, skills (progressive disclosure), knowledge chunks, memory, run traces, approvals, schedules, encrypted BYOK key |
| Business data + auth | **Supabase** (`supabase/migrations`) | orgs, memberships, licenses, seats (cap enforced in SQL), hidden discount codes, prepaid credit ledger with hard stop, usage |
| Files | **Cloudflare R2** | seed files, uploads; served only by short-lived HMAC-signed, license-gated URLs |
| Tools | **Composio** | one Composio user per workspace; side-effecting tools queued for human approval |
| Models | **BYOK or prepaid credits** | never fronted: no key and no paid balance → the run is refused (HTTP 402) |

## The PAL pattern (what this template implements)

PAL = **Prompt Abstraction Layer** in the ROSTR ecosystem — it compiles natural-language intent into
structured agent manifests (source of truth: `diamitani/rostr-pal-skill`, `diamitani/pal-agent-builder`,
`diamitani/agent-infrastructure-template`, `diamitani/agent-skills`). This template uses PAL twice:

1. **Build time — intake → agent package.** `agent.yaml` *is* a PAL Agent Builder intake
   (`project_id, requester, classification, job, file_gathering, tools_needed, oauth_credentials,
   approval_gates, deploy`) plus a `backend:` block. `create-agent` runs the vendored
   `pal-agent-builder` generator (same validation, secret redaction and approval-gate policy) to emit
   `agent/pal/` — `soul.md`, `manifest.json` (tool-permission matrix + function contracts),
   `BUILD_PROMPT.md`, the 6-procedure ROSTR skill kit, memory schema, KB index — and a filled
   `agent/covenant.md` (agent-infrastructure-template v1.0). It then compiles those into runtime seeds:
   the system prompt (persona/soul + JTBD + non-goals + always-gate list), approval rules (PAL gates →
   Composio slug rules), Composio toolkits, skills, knowledge and pricing.
2. **Run time — request → run manifest.** Every message goes through a zero-token PAL pre-pass in the
   agent: **Parse → Ambiguity scan → Latent intent → Expand → Compile**, with the ROSTR *One Must Act*
   wholeness check (`backend.pal.required_inputs`) and bounded defaults (`backend.pal.defaults`). The
   manifest is stored as step 1 of the run trace and injected into the system prompt, so you can *see*
   what the agent understood instead of guessing.

How the agent-infrastructure-template **10-step runtime** maps onto a run:

| # | Step | Here |
|---|---|---|
| 1-3 | Intake / Compile / Store | `/api/chat`, file uploads → R2 + chunked knowledge, run row in DO SQLite |
| 4-5 | Extract / Assess | PAL compile: intent, candidate skills, ambiguity, wholeness |
| 6 | Enhance | `search_knowledge` (RAG over ingested prompts/files/links), workspace memory |
| 7 | Plan | system prompt = active instruction version + skill menu + run manifest |
| 8 | Build | AI SDK tool loop: `load_skill`, `composio_execute`, `remember`, `list_connections` |
| 9 | Test | approval gate (sends/CRM writes queued with exact args), step-capped loop, trace |
| 10 | Submit | answer + trace + pending approvals in Studio; schedules re-enter at step 1 |

## Money flow (never out of pocket)

* **BYOK** (default, `byok_discount_pct` off the plan): the customer's key is AES-GCM
  encrypted inside their own Durable Object; their provider bills them.
* **Prepaid credits**: customers pay first (Stripe or manual transfer) → `topup_credits()` is called only
  after the payment clears (idempotent on `payment_ref`) → you top up the platform gateway key
  (`CREDITS_PROVIDER_API_KEY`, default Vercel AI Gateway/OpenRouter-compatible) from that money. Every run
  calls `reserve_credits()` (row-locked; returns false when the balance can't cover `max_run_cents`) before
  the model is touched, then `settle_credits()` releases the unused part.

## Use it (3–4 commands)

```bash
npm install                                                    # CLI deps (yaml)
npm run create-agent -- --from examples/tiny-faq/agent.yaml --out ../my-agent
cd ../my-agent && scripts/create-agent.sh                  # plan; add --apply to provision (no Terraform)
#   …or the Terraform path:  scripts/terraform-apply.sh [--apply]
```

`create-agent --dry-run` validates and prints the plan without writing. `--offline` skips link fetches.
Provisioning needs env vars only (never committed, never printed):
`CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID SUPABASE_ACCESS_TOKEN SUPABASE_ORG_ID VERCEL_TOKEN`
(+ optional `VERCEL_SCOPE COMPOSIO_API_KEY CREDITS_PROVIDER_API_KEY STUDIO_ADMIN_EMAILS`). For Terraform,
export the same as `TF_VAR_*` (see `infra/terraform/terraform.tfvars.example`).

## agent.yaml reference

```yaml
# --- PAL intake (pal-agent-builder schema; validated) ---
project_id, agent_slug, requester{name,role,goal_statement,approver},
classification{category,type,risk_class,data_sensitivity,autonomy_level},
job{situation,motivation,outcome,trigger,success_metric,non_goals[]},
file_gathering{files[{ref}], knowledge_sources[urls or names], research_targets, freshness},
tools_needed[{capability,suggested_provider,access}], oauth_credentials{entries[],no_secrets_acknowledged:true},
approval_gates{always_gate[],approver,auto_approved_actions[]}, deploy{target,memory_namespace,retention}
# --- default backend block ---
backend:
  name, description
  persona: { system_prompt, greeting }        # falls back to the PAL soul.md
  model: { default, temperature, max_steps }
  inputs: { prompts: [{title,text}], files: [paths], links: [urls] }
  skills: [ {manifest: skills.json} | {dir: skills/} | {path: SKILL.md} | {url: https://…/SKILL.md} ]
  composio: { toolkits: [...] }
  approvals: { default, rules: [{match: "GMAIL_SEND_*", action: allow|require_approval|deny}] }
  pal: { required_inputs: [...], defaults: {...} }
  billing: { byok_discount_pct, credits{enabled,max_run_cents,price_per_mtok_cents,model}, tiers[] }
  schedules: [{ id, cron, prompt }]
```

Example: `examples/tiny-faq/agent.yaml` (one file + one link, BYOK-only).

## Layout

```
apps/agent/        Cloudflare Worker: PalAgent Durable Object (agent.ts), PAL pre-pass (pal.ts),
                   credits ledger client, Composio, crypto; seeds in src/seed/*.json
apps/studio/       Next.js studio (Supabase magic-link auth; dev mode without Supabase)
supabase/          migrations (orgs, licenses, seats, discount codes, credit ledger, RLS)
infra/terraform/   cloudflare (Worker + R2 + workers.dev) · supabase (project + keys) · vercel (project + env)
scripts/           create-agent.sh (no-Terraform), terraform-apply.sh, db-apply.sh, upload.sh, deploy.sh, new-agent.sh
cli/               create-agent CLI + vendored pal-agent-builder generator
skill/SKILL.md     pal-agent-setup skill (how an agent should drive this end to end)
examples/          tiny-faq
```

## Worker API (studio → worker, `Authorization: Bearer AGENT_SHARED_SECRET`, `x-workspace-id`)

`GET /api/state` · `GET|POST /api/instructions` · `POST /api/instructions/activate` ·
`GET|POST /api/skills` · `GET|PATCH|DELETE /api/skills/:slug` · `POST /api/chat` · `GET /api/runs` ·
`GET /api/runs/:id` · `GET /api/approvals` · `POST /api/approvals/:id` · `GET /api/billing` ·
`POST|DELETE /api/byok` · `GET|POST /api/knowledge` · `GET /api/memory` · `GET|POST /api/schedules` ·
`DELETE /api/schedules/:id` · `PUT /api/files/:key` · `POST /api/files/sign` · public `GET /files/…?exp&sig`.

## Guardrails baked in

No fronted spend (402 without BYOK or paid balance) · secrets only via env/stdin, generated ones kept in
git-ignored `.secrets/` · PAL secret redaction on every intake artifact and ingested text · side-effecting
Composio calls queued and executed only with the exact reviewed args · `*_DELETE_*` deniable per agent ·
seat cap enforced in SQL · signed URLs expire (≤1 h) and check the license · admin-only writes in Studio.

## Backend skill agent

Agent creation on this backend uses the `pal-agent-setup` skill, vendored at `skills/pal-agent-setup/` and
pinned in `pal-agent-setup-skill.lock.json` (refresh with `scripts/sync-pal-agent-setup-skill.sh`). See
`docs/adapters/pal-cloudflare.md#backend-skill-agent-pal-agent-setup`.
