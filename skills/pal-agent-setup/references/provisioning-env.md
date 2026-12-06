# Provisioning

Provisioning creates real resources in the owner's accounts. Do it only after the owner says go, and only on
free tiers unless they approve a specific paid item. Both paths plan only until `--apply`.

## Environment variables (set by the owner; never echo, log or commit them)

| Variable | Needed for | Notes |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | Worker, R2 | scopes: Workers Scripts:Edit, Workers R2 Storage:Edit, Account Settings:Read |
| `CLOUDFLARE_ACCOUNT_ID` | Worker, R2 | not secret, but treat as account data |
| `SUPABASE_ACCESS_TOKEN` | project, migrations | personal access token (Management API) |
| `SUPABASE_ORG_ID` | project | organization slug/id |
| `VERCEL_TOKEN` | studio project + deploy | |
| `VERCEL_SCOPE` | optional | team slug |
| `COMPOSIO_API_KEY` | optional | enables approved tool execution |
| `CREDITS_PROVIDER_API_KEY` | optional | platform model key behind prepaid credits (OpenRouter-compatible). Top it up only from cleared customer payments |
| `STUDIO_ADMIN_EMAILS` | optional | comma list of studio admins |

Terraform path: export the same values as `TF_VAR_*`, plus `cloudflare_account_id`, `workers_dev_subdomain` and
`supabase_organization_id` (see `infra/terraform/terraform.tfvars.example` in the generated agent).
State and `*.tfvars` are git-ignored.

## Path A: no Terraform (inside the generated agent dir)
```bash
scripts/create-agent.sh            # plan only
scripts/create-agent.sh --apply    # Supabase project + migrations, R2 bucket, wrangler deploy + secrets via stdin, upload, Vercel link/env/deploy
```
Writes `.agent-outputs.json` (agent_url, studio_url, supabase_url, supabase_project_ref, r2_bucket: all non-secret).
Generated secrets (shared secret, signing key, encryption key) are created once under `.secrets/` (chmod 700, git-ignored) and passed to the platforms through stdin.

## Path B: Terraform
```bash
scripts/terraform-apply.sh            # init + plan
scripts/terraform-apply.sh --apply
```
Providers: cloudflare ~>5, supabase ~>1, vercel ~>3. Secrets only through variables.

## After provisioning (owner's to-dos, not yours)
- Add the studio URL to the Supabase auth redirect list.
- Enable R2 in Cloudflare if it is not on yet.
- Add the owner's BYOK key in the studio Billing page (or run a paid credits top-up through their payment flow).
- Connect Composio toolkits for the apps the agent uses.
