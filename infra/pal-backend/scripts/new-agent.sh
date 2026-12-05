#!/usr/bin/env bash
# agent-infrastructure-template compatible entry point.
# Usage: scripts/new-agent.sh <agent.yaml> [out-dir]   (wraps the create-agent CLI)
source "$(dirname "$0")/lib.sh"
SPEC="${1:?usage: new-agent.sh <agent.yaml> [out-dir]}"
shift
node "$ROOT/cli/bin/create-agent.mjs" --from "$SPEC" ${1:+--out "$1"}
