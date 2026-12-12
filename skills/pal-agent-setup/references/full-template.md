# Full template: diamitani/pal-agent-template

Private repo: https://github.com/diamitani/pal-agent-template (needs read access: `gh auth login` or a git credential).
`scripts/fetch-template.sh` clones it for you. It holds the real runtime, studio, migrations, Terraform and CLI,
plus a full example (`examples/markus`: 69 skills, pricing tiers, schedules) and `examples/tiny-faq`.

## Layout
```
apps/agent/        Cloudflare Worker: PalAgent Durable Object, PAL pre-pass, credits client, Composio, crypto; seeds in src/seed/*.json
apps/studio/       Next.js studio (Supabase magic-link auth; dev mode without Supabase)
supabase/          migrations: orgs, memberships, licenses, seats, discount codes, credit ledger, RLS
infra/terraform/   cloudflare (Worker, R2, workers.dev) + supabase (project, keys) + vercel (project, env)
scripts/           create-agent.sh (no Terraform), terraform-apply.sh, db-apply.sh, upload.sh, deploy.sh, new-agent.sh
cli/               create-agent CLI + vendored pal-agent-builder generator
skill/SKILL.md     the original skill text (this repo is its portable packaging)
examples/          markus, tiny-faq
```

## create-agent
```bash
npm install
npm run create-agent -- --from agent.yaml --dry-run          # validate + plan, writes nothing
npm run create-agent -- --from agent.yaml --out ../my-agent  # scaffold
```
Flags: `--from <agent.yaml>` (required), `--out <dir>` (default `./<agent_slug>`), `--dry-run`, `--offline`
(skip link and remote-skill fetches; recorded as pending), `--force` (write into a non-empty dir).
It validates the intake, writes `agent/pal/*` (soul.md, manifest, skills, mcp, functions, BUILD_PROMPT) and
`agent/covenant.md`, ingests prompts/files/links with secret redaction, seeds `apps/agent/src/seed/*.json`,
rewrites slugs in wrangler/terraform, and writes `PAL_BUILD_REPORT.md`.

## Worker API (studio to worker; `Authorization: Bearer AGENT_SHARED_SECRET`, `x-workspace-id`)
`GET /health` (public) · `GET /api/state` · `GET|POST /api/instructions` · `POST /api/instructions/activate` ·
`GET|POST /api/skills` · `GET|PATCH|DELETE /api/skills/:slug` · `POST /api/chat` · `GET /api/runs` · `GET /api/runs/:id` ·
`GET /api/approvals` · `POST /api/approvals/:id` · `GET /api/billing` · `POST|DELETE /api/byok` ·
`GET|POST /api/knowledge` · `GET /api/memory` · `GET|POST /api/schedules` · `DELETE /api/schedules/:id` ·
`PUT /api/files/:key` · `POST /api/files/sign` · public signed `GET /files/...`.

## Related sources of truth
`diamitani/rostr-pal-skill`, `diamitani/pal-agent-builder` (intake to soul.md + manifest + skills + mcp + functions),
`diamitani/agent-infrastructure-template` (covenant, 10-step runtime, Terraform, scripts), `diamitani/agent-skills`.
