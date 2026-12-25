#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
echo "Syncing latest Himawari-9 live satellite clouds and rendering real-time 2K 3D Earth wallpapers..."
node "${SCRIPT_DIR}/update-earth.mjs" --force --verbose
echo "Done! Reopen or switch Home view in Antigravity if the cached image does not refresh immediately."
