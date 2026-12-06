---
title: PAL Agent (Cloudflare)
summary: Default agent backend: PAL manifests on a Cloudflare Agents runtime with Supabase, R2 and BYOK or prepaid credits
---

The `pal_cloudflare` adapter is the default agent backend for 6thagent. It sends each heartbeat to a
**PAL runtime**: a Cloudflare Worker built on the Agents SDK, with one Durable Object per company. Each
Durable Object holds versioned instructions, skills, knowledge, memory, run traces, an approvals queue
and schedules. Supabase stores licenses, seats and the prepaid-credit ledger. R2 stores files. A
Next.js studio on Vercel manages it all.

The whole stack is in [`infra/pal-backend`](../../infra/pal-backend/README.md): the worker, the studio,
the Supabase migrations, Terraform, a no-Terraform script and the `create-agent` CLI.

## How it fits

```
agent.yaml (PAL intake + backend block)
   └─ create-agent ──► <agent>/ (worker + studio + seeds + terraform)
                          └─ scripts/create-agent.sh --apply   (or scripts/terraform-apply.sh --apply)
Paperclip agent (adapterType: pal_cloudflare, agentUrl, PAL_AGENT_SHARED_SECRET)
   └─ heartbeat ──► POST {agentUrl}/api/chat   (x-workspace-id: companyId)
                    GET  {agentUrl}/api/runs/:id  → transcript, usage, cost, pending approvals
```

## Configuration Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `agentUrl` | string | Yes | Worker URL (output `agent_url` of the scripts or Terraform) |
| `env.PAL_AGENT_SHARED_SECRET` | secret | Yes | The worker's `AGENT_SHARED_SECRET` (use a secret ref) |
| `workspaceId` | string | No | Durable Object / Supabase org id. Defaults to the company id |
| `palManifestPath` | string | No | A `create-agent` output dir. When it changes, the compiled instructions and skills are synced to the runtime, keyed by hash |
| `promptTemplate` | string | No | Heartbeat prompt template |
| `timeoutSec` | number | No | Request timeout (default 300) |

## Backend skill agent (`pal-agent-setup`)

When `pal_cloudflare` is the backend, the agent-creation flow is driven by the **pal-agent-setup** skill
(source: private repo `diamitani/pal-agent-setup-skill`, vendored here at `skills/pal-agent-setup/`).
It takes prompts, files and links, writes and validates an `agent.yaml`, and generates the agent with the
PAL template (never provisioning without explicit approval).

- **Default attach.** `skills/` is auto-imported into every company library
  (key `paperclipai/paperclip/pal-agent-setup`). Any agent created with `adapterType: "pal_cloudflare"`
  gets that key in `paperclipSkillSync.desiredSkills`. For CEOs it is added next to the core skills
  (`defaultRoleSkillSelections` in `server/src/routes/agents.ts`). Other adapters are unchanged.
  `paperclip-create-agent` step 6 points to it for this adapter.
- **Skills UI.** The adapter implements `listSkills` / `syncSkills` (ephemeral mode), so the skills panel works.
- **Runtime delivery.** Before a run, desired skills are pushed to the worker (`POST /api/skills`) so the
  runtime agent can `load_skill` them. `SKILL.md` and `references/*.md` are folded into one body
  (60,000 chars max, 20,000 per reference). Pushes happen once per content hash (`skillsHash` in session
  params), emit `pal.skills_synced` / `pal.skills_sync_failed`, and a failed push never blocks the run.
  Paperclip control-plane skills (`paperclip`, `paperclip-board`, `paperclip-create-agent`,
  `paperclip-converting-plans-to-tasks`, `para-memory-files`, `first-task`, `slack`, `agentmail`) are not pushed.
  Note: a push re-enables a skill an admin disabled in the runtime when its content changes.
- **Updating the vendored copy.** `scripts/sync-pal-agent-setup-skill.sh [version]` downloads the release
  asset with `gh`, verifies its SHA-256 and rewrites `infra/pal-backend/pal-agent-setup-skill.lock.json`.
  Requires `gh auth login` with access to the private repo.
- **Manual attach.** Add `paperclipai/paperclip/pal-agent-setup` to any agent's desired skills.
- **Licence.** The skill is all-rights-reserved (Patrick Diamitani); confirm before publishing this repo
  publicly with the vendored copy.

## Billing (never fronted)

- **BYOK**: the customer saves their own model key in the studio. It is stored AES-GCM encrypted in
  their Durable Object, and runs report `billingType: "api"` with `costUsd: 0`.
- **Prepaid credits**: before the model is called, every run reserves its maximum cost from the Supabase
  ledger, then settles the actual cost. These runs report `billingType: "credits"` with the real cost.
- **Neither**: the worker returns HTTP 402 and the adapter fails fast with `errorCode: "pal_no_model_access"`.

## Approvals

Side-effecting tools (sends, posts, CRM writes) are queued in the runtime's approvals queue with their
exact arguments. The run result lists `pendingApprovals`. Nothing runs until an admin approves it in
the studio.

## Environment Test

"Test Environment" checks the URL and secret, whether the manifest can be read (if set), `GET /health`,
`GET /api/state`, and the current billing mode (BYOK, credits or none).
