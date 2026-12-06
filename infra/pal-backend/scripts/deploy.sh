#!/usr/bin/env bash
# Re-deploy after changes: typecheck + build both apps, deploy worker (wrangler) and studio (vercel).
# Usage: scripts/deploy.sh [agent|studio|all]
source "$(dirname "$0")/lib.sh"
WHAT="${1:-all}"
if [ "$WHAT" = all ] || [ "$WHAT" = agent ]; then
  cd "$ROOT/apps/agent" && npm run typecheck && npx wrangler deploy
fi
if [ "$WHAT" = all ] || [ "$WHAT" = studio ]; then
  cd "$ROOT/apps/studio" && npm run typecheck && npm run build && npx -y vercel@latest deploy --prod
fi
