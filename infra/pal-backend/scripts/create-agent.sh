#!/usr/bin/env bash
# No-Terraform provisioning for a generated agent repo (output of `create-agent --from agent.yaml`).
# Provisions: Supabase project (+ migrations), R2 bucket, Cloudflare Worker (+ secrets),
# seed files -> R2, Vercel studio project (+ env vars) and a production deploy.
#
#   scripts/create-agent.sh            # PLAN ONLY (default): prints what would happen
#   scripts/create-agent.sh --apply    # actually provision (creates billable-tier-free resources)
#
# Required env: CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID SUPABASE_ACCESS_TOKEN SUPABASE_ORG_ID VERCEL_TOKEN
# Optional env: SUPABASE_REGION (us-east-1) VERCEL_SCOPE (team slug) COMPOSIO_API_KEY CREDITS_PROVIDER_API_KEY
#               STUDIO_ADMIN_EMAILS SUPABASE_PROJECT_REF (reuse an existing project)
source "$(dirname "$0")/lib.sh"
APPLY=0; [ "${1:-}" = "--apply" ] && APPLY=1
SLUG="$(agent_slug)"
[ "$SLUG" != "pal-agent" ] || warn "slug is still the template default; run create-agent --from agent.yaml first"
WORKER="${SLUG}-agent"; BUCKET="${SLUG}-files"; STUDIO="${SLUG}-studio"

cat <<PLAN
Agent:     $SLUG
Supabase:  project '$SLUG' in org \$SUPABASE_ORG_ID (${SUPABASE_REGION:-us-east-1}); apply supabase/migrations/*.sql
R2:        bucket '$BUCKET'
Worker:    '$WORKER' (Durable Object PalAgent, R2 binding FILES) + secrets
Seed:      seed-files/* -> r2://$BUCKET/seed/
Vercel:    project '$STUDIO' (apps/studio) + env vars, production deploy
Spend:     free tiers only; no model credits are bought or fronted.
PLAN
[ $APPLY -eq 1 ] || { say "Plan only. Re-run with --apply to provision."; exit 0; }

need CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID SUPABASE_ACCESS_TOKEN SUPABASE_ORG_ID VERCEL_TOKEN
need_bin node; need_bin npx; need_bin curl
SB_API="https://api.supabase.com/v1"
sb() { curl -fsS -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "content-type: application/json" "$@"; }

# 1. Supabase
REF="${SUPABASE_PROJECT_REF:-}"
if [ -z "$REF" ]; then
  say "Creating Supabase project $SLUG"
  DB_PASS="$(secret_get_or_create supabase_db_password 'rand_hex 24')"
  REF="$(sb -X POST "$SB_API/projects" -d "$(node -e 'console.log(JSON.stringify({name:process.argv[1],organization_id:process.argv[2],region:process.argv[3],db_pass:process.argv[4]}))' "$SLUG" "$SUPABASE_ORG_ID" "${SUPABASE_REGION:-us-east-1}" "$DB_PASS")" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).id))')"
fi
echo "$REF" > "$SECRETS_DIR/supabase_project_ref" 2>/dev/null || { mkdir -p "$SECRETS_DIR"; echo "$REF" > "$SECRETS_DIR/supabase_project_ref"; }
say "Waiting for Supabase project $REF to be healthy"
for i in $(seq 1 60); do
  st="$(sb "$SB_API/projects/$REF" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).status))')"
  [ "$st" = "ACTIVE_HEALTHY" ] && break; sleep 10
done
SUPABASE_URL="https://$REF.supabase.co"
KEYS="$(sb "$SB_API/projects/$REF/api-keys?reveal=true")"
ANON_KEY="$(node -e 'const k=JSON.parse(process.argv[1]);console.log((k.find(x=>x.name==="anon")||{}).api_key||"")' "$KEYS")"
SERVICE_KEY="$(node -e 'const k=JSON.parse(process.argv[1]);console.log((k.find(x=>x.name==="service_role")||{}).api_key||"")' "$KEYS")"
[ -n "$SERVICE_KEY" ] || die "could not read Supabase API keys"
"$ROOT/scripts/db-apply.sh" "$REF"

# 2-3. R2 + Worker
export CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID
cd "$ROOT/apps/agent"
[ -d node_modules ] || npm install --no-audit --no-fund
say "Creating R2 bucket $BUCKET (ok if it already exists)"
npx wrangler r2 bucket create "$BUCKET" || warn "bucket create returned non-zero (may already exist)"
SHARED="$(secret_get_or_create agent_shared_secret 'rand_hex 32')"
ENCKEY="$(secret_get_or_create agent_encryption_key 'rand_b64 32')"
say "Deploying worker $WORKER"
DEPLOY_OUT="$(npx wrangler deploy --var "SUPABASE_URL:$SUPABASE_URL" --var "ALLOWED_ORIGINS:https://$STUDIO.vercel.app,http://localhost:3000" 2>&1)" || { echo "$DEPLOY_OUT" | grep -v -i secret; die "worker deploy failed"; }
AGENT_URL="$(echo "$DEPLOY_OUT" | grep -oE 'https://[a-z0-9.-]+\.workers\.dev' | head -1)"
put_secret() { [ -n "$2" ] && printf '%s' "$2" | npx wrangler secret put "$1" >/dev/null && say "secret $1 set"; }
put_secret AGENT_SHARED_SECRET "$SHARED"
put_secret AGENT_ENCRYPTION_KEY "$ENCKEY"
put_secret SUPABASE_SERVICE_ROLE_KEY "$SERVICE_KEY"
put_secret COMPOSIO_API_KEY "${COMPOSIO_API_KEY:-}" || true
put_secret CREDITS_PROVIDER_API_KEY "${CREDITS_PROVIDER_API_KEY:-}" || true

# 4. seed files
"$ROOT/scripts/upload.sh"

# 5. Vercel studio
cd "$ROOT/apps/studio"
SCOPE=(); [ -n "${VERCEL_SCOPE:-}" ] && SCOPE=(--scope "$VERCEL_SCOPE")
V() { npx -y vercel@latest --token "$VERCEL_TOKEN" "${SCOPE[@]}" "$@"; }
say "Linking Vercel project $STUDIO"
V link --yes --project "$STUDIO" >/dev/null
add_env() { for target in production preview; do V env rm "$1" "$target" --yes >/dev/null 2>&1 || true; printf '%s' "$2" | V env add "$1" "$target" >/dev/null; done; say "vercel env $1 set"; }
add_env AGENT_URL "$AGENT_URL"
add_env AGENT_SHARED_SECRET "$SHARED"
add_env NEXT_PUBLIC_SUPABASE_URL "$SUPABASE_URL"
add_env NEXT_PUBLIC_SUPABASE_ANON_KEY "$ANON_KEY"
add_env SUPABASE_SERVICE_ROLE_KEY "$SERVICE_KEY"
[ -n "${STUDIO_ADMIN_EMAILS:-}" ] && add_env STUDIO_ADMIN_EMAILS "$STUDIO_ADMIN_EMAILS"
say "Deploying studio"
STUDIO_URL="$(V deploy --prod --yes 2>/dev/null | grep -oE 'https://[^ ]+\.vercel\.app' | tail -1)"

cat > "$ROOT/.agent-outputs.json" <<OUT
{ "agent_url": "$AGENT_URL", "studio_url": "$STUDIO_URL", "supabase_url": "$SUPABASE_URL", "supabase_project_ref": "$REF", "r2_bucket": "$BUCKET" }
OUT
say "Done. Non-secret outputs in .agent-outputs.json; generated secrets in .secrets/ (git-ignored, never printed)."
cat "$ROOT/.agent-outputs.json"
