#!/usr/bin/env bash
# Refresh the vendored pal-agent-setup skill (skills/pal-agent-setup) from its GitHub release.
#   scripts/sync-pal-agent-setup-skill.sh [--version 0.1.1]
# The source repo is private: uses your own `gh auth login`. Verifies the release's SHA256SUMS, replaces
# skills/pal-agent-setup and rewrites infra/pal-backend/pal-agent-setup-skill.lock.json. Commit the result.
set -euo pipefail
REPO="${PAL_SETUP_REPO:-diamitani/pal-agent-setup-skill}"
VERSION="$(python3 -c 'import json; print(json.load(open("infra/pal-backend/pal-agent-setup-skill.lock.json"))["release"].lstrip("v"))' 2>/dev/null || echo 0.1.0)"
while [ $# -gt 0 ]; do case "$1" in --version) VERSION="${2#v}"; shift ;; *) echo "unknown argument: $1" >&2; exit 2 ;; esac; shift; done
cd "$(git rev-parse --show-toplevel)"
command -v gh >/dev/null || { echo "gh is required (private repo): https://cli.github.com" >&2; exit 1; }
ASSET="pal-agent-setup-skill-$VERSION.zip"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
gh release download "v$VERSION" -R "$REPO" -p "$ASSET" -p SHA256SUMS -D "$TMP"
(cd "$TMP" && grep " $ASSET\$" SHA256SUMS | sha256sum -c - >/dev/null) || { echo "checksum mismatch for $ASSET" >&2; exit 1; }
SHA="$(cd "$TMP" && sha256sum "$ASSET" | cut -d' ' -f1)"
python3 -c 'import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$TMP/$ASSET" "$TMP/x"
[ -f "$TMP/x/pal-agent-setup/SKILL.md" ] || { echo "unexpected zip layout" >&2; exit 1; }
rm -rf skills/pal-agent-setup && cp -R "$TMP/x/pal-agent-setup" skills/pal-agent-setup
cat > infra/pal-backend/pal-agent-setup-skill.lock.json <<JSON
{
  "skill": "pal-agent-setup",
  "source": "https://github.com/$REPO",
  "release": "v$VERSION",
  "asset": "$ASSET",
  "sha256": "$SHA",
  "vendoredTo": "skills/pal-agent-setup",
  "bundledSkillKey": "paperclipai/paperclip/pal-agent-setup"
}
JSON
echo "Vendored pal-agent-setup v$VERSION ($SHA). Review and commit skills/pal-agent-setup and the lock file."
