#!/usr/bin/env bash
# Terraform path: build the worker bundle, plan/apply infra/terraform, then apply DB migrations + seed files.
# Secrets come from TF_VAR_* env vars (see infra/terraform/terraform.tfvars.example). Default = plan only.
source "$(dirname "$0")/lib.sh"
need_bin terraform
cd "$ROOT/apps/agent" && { [ -d node_modules ] || npm install --no-audit --no-fund; } && npm run build >/dev/null
cd "$ROOT/infra/terraform"
terraform init -input=false >/dev/null
if [ "${1:-}" != "--apply" ]; then terraform plan -input=false; say "Plan only. Re-run with --apply."; exit 0; fi
terraform apply -input=false
REF="$(terraform output -raw supabase_project_ref)"
SUPABASE_ACCESS_TOKEN="${SUPABASE_ACCESS_TOKEN:-${TF_VAR_supabase_access_token:-}}" "$ROOT/scripts/db-apply.sh" "$REF"
CLOUDFLARE_API_TOKEN="${CLOUDFLARE_API_TOKEN:-${TF_VAR_cloudflare_api_token:-}}" "$ROOT/scripts/upload.sh"
terraform output
