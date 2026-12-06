#!/usr/bin/env bash
# Fetch diamitani/pal-agent-template (private) and run create-agent on an agent.yaml.
#   fetch-template.sh --spec agent.yaml [--out DIR] [--dry-run] [--offline] [--force]
#                     [--template-dir DIR] [--ref REF] [--repo OWNER/NAME] [--cache DIR]
# Never provisions anything: it only validates, clones, installs CLI deps and scaffolds locally.
# Auth for the private repo comes from your own `gh auth login` or git credentials; nothing is printed.
set -euo pipefail

SPEC=""; OUT=""; TEMPLATE_DIR=""; REF="${PAL_TEMPLATE_REF:-main}"
REPO="${PAL_TEMPLATE_REPO:-diamitani/pal-agent-template}"
CACHE="${PAL_TEMPLATE_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/pal-agent-template}"
PASS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --spec) SPEC="$2"; shift ;;
    --out) OUT="$2"; shift ;;
    --template-dir) TEMPLATE_DIR="$2"; shift ;;
    --ref) REF="$2"; shift ;;
    --repo) REPO="$2"; shift ;;
    --cache) CACHE="$2"; shift ;;
    --dry-run|--offline|--force) PASS+=("$1") ;;
    -h|--help) sed -n 2,7p "$0"; exit 0 ;;
    *) echo "unknown argument: $1 (see --help)" >&2; exit 2 ;;
  esac; shift
done
[ -n "$SPEC" ] || { echo "usage: fetch-template.sh --spec agent.yaml [--out DIR] [--dry-run]" >&2; exit 2; }
[ -f "$SPEC" ] || { echo "spec not found: $SPEC" >&2; exit 2; }
command -v node >/dev/null 2>&1 || { echo "missing required tool: node (>= 18.17)" >&2; exit 1; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
say() { printf '==> %s\n' "$*"; }

# 1. Validate first (offline, no template needed).
say "Validating $SPEC"
node "$HERE/validate-agent-yaml.mjs" "$SPEC"

# 2. Locate or fetch the template.
if [ -n "$TEMPLATE_DIR" ]; then
  [ -f "$TEMPLATE_DIR/cli/bin/create-agent.mjs" ] || { echo "not a pal-agent-template checkout: $TEMPLATE_DIR" >&2; exit 1; }
  T="$(cd "$TEMPLATE_DIR" && pwd)"
else
  command -v git >/dev/null 2>&1 || { echo "missing required tool: git" >&2; exit 1; }
  T="$CACHE/$(echo "$REPO" | tr '/' '_')"
  if [ -d "$T/.git" ]; then
    say "Updating template cache ($REPO@$REF)"
    git -C "$T" fetch --quiet --depth 1 origin "$REF"
    git -C "$T" checkout --quiet --detach FETCH_HEAD
  else
    say "Cloning $REPO@$REF (needs read access to the private repo)"
    mkdir -p "$(dirname "$T")"
    if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
      gh repo clone "$REPO" "$T" -- --quiet --depth 1 --branch "$REF"
    else
      git clone --quiet --depth 1 --branch "$REF" "https://github.com/$REPO.git" "$T" \
        || { echo "clone failed: run 'gh auth login' (or configure git credentials) for $REPO, or pass --template-dir" >&2; exit 1; }
    fi
  fi
fi

# 3. Install the CLI's own deps (yaml) once.
if [ ! -d "$T/node_modules/yaml" ]; then
  say "Installing create-agent dependencies"
  (cd "$T" && if [ -f package-lock.json ]; then npm ci --silent --no-audit --no-fund; else npm install --silent --no-audit --no-fund; fi)
fi

# 4. Scaffold. Relative paths in the spec (files, skills) resolve against the spec's own folder.
SPEC_ABS="$(cd "$(dirname "$SPEC")" && pwd)/$(basename "$SPEC")"
ARGS=(--from "$SPEC_ABS")
if [ -n "$OUT" ]; then mkdir -p "$(dirname "$OUT")"; ARGS+=(--out "$(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT")"); fi
say "Running create-agent ${PASS[*]:-}"
node "$T/cli/bin/create-agent.mjs" "${ARGS[@]}" ${PASS[@]+"${PASS[@]}"}

if [[ " ${PASS[*]:-} " != *" --dry-run "* ]]; then
  cat <<NEXT

Scaffolded. Review PAL_BUILD_REPORT.md in the output dir. Nothing was provisioned.
To provision (needs the owner's go-ahead and their own env vars, see references/provisioning-env.md):
  cd <out> && scripts/create-agent.sh            # plan only; add --apply to create resources
NEXT
fi
