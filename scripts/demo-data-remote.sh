#!/usr/bin/env bash
# Runs ON THE VM, piped over SSH by .github/workflows/demo-data.yml — not meant to be
# run from a developer machine.
set -euo pipefail

BASE_DIR="${DALEELEX_BASE_DIR:-/opt/daleelex}"
TOOL="dist/demo/prisma/seedDemo.js"

# The tool reads DATABASE_URL from the .env in this directory, as the API does.
cd "$BASE_DIR/current/api"
if [ ! -f "$TOOL" ]; then
  echo "The deployed release has no demo data tool. Run the CD workflow first." >&2
  exit 1
fi

# Every change is preceded by a full backup; the tool stops if that fails.
WRITE=(--allow-remote --backup-dir "$BASE_DIR/backups")

case "${1:-}" in
  preview-load) node "$TOOL" --preview ;;
  load) node "$TOOL" "${WRITE[@]}" ;;
  preview-remove) node "$TOOL" --remove --preview ;;
  remove) node "$TOOL" --remove "${WRITE[@]}" ;;
  *)
    echo "Unknown action." >&2
    exit 1
    ;;
esac
