#!/usr/bin/env bash
# Apply supabase/migrations/*.sql to a project via the Supabase Management API (no CLI needed).
# Usage: SUPABASE_ACCESS_TOKEN=... scripts/db-apply.sh <project-ref>
# Alternative with the Supabase CLI: supabase link --project-ref <ref> && supabase db push
source "$(dirname "$0")/lib.sh"
REF="${1:-${SUPABASE_PROJECT_REF:-}}"; [ -n "$REF" ] || die "usage: db-apply.sh <project-ref>"
need SUPABASE_ACCESS_TOKEN
for f in "$ROOT"/supabase/migrations/*.sql; do
  say "applying $(basename "$f")"
  node -e 'console.log(JSON.stringify({query: require("fs").readFileSync(process.argv[1], "utf8")}))' "$f" \
    | curl -fsS -X POST "https://api.supabase.com/v1/projects/$REF/database/query" \
        -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "content-type: application/json" --data-binary @- >/dev/null
done
say "migrations applied"
