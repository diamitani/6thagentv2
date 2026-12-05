#!/usr/bin/env bash
# Upload seed-files/* (from create-agent) to the agent's R2 bucket under seed/.
source "$(dirname "$0")/lib.sh"
SLUG="$(agent_slug)"; BUCKET="${SLUG}-files"
[ -d "$ROOT/seed-files" ] || { say "no seed-files/ to upload"; exit 0; }
cd "$ROOT/apps/agent"
for f in "$ROOT"/seed-files/*; do
  [ "$(basename "$f")" = "manifest.json" ] && continue
  say "r2 put $BUCKET/seed/$(basename "$f")"
  npx wrangler r2 object put "$BUCKET/seed/$(basename "$f")" --file "$f" --remote >/dev/null
done
