#!/usr/bin/env bash
# Shared helpers. Secrets are passed via env/stdin only and are never echoed.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SECRETS_DIR="$ROOT/.secrets"            # git-ignored, chmod 700
say()  { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31mxx\033[0m %s\n' "$*" >&2; exit 1; }
need() { for v in "$@"; do [ -n "${!v:-}" ] || die "missing env var $v"; done; }
need_bin() { command -v "$1" >/dev/null 2>&1 || die "missing command: $1"; }
agent_slug() { node -e 'const j=require(process.argv[1]);console.log(j.slug)' "$ROOT/apps/agent/src/seed/agent.config.json"; }
rand_b64() { node -e "console.log(require('crypto').randomBytes(${1:-32}).toString('base64'))"; }
rand_hex() { node -e "console.log(require('crypto').randomBytes(${1:-24}).toString('hex'))"; }
# Persist a generated secret once (re-runs reuse it). Never printed.
secret_get_or_create() {
  local name="$1" gen="$2"; mkdir -p "$SECRETS_DIR"; chmod 700 "$SECRETS_DIR"
  local f="$SECRETS_DIR/$name"
  if [ ! -s "$f" ]; then (umask 077; eval "$gen" > "$f"); fi
  cat "$f"
}
