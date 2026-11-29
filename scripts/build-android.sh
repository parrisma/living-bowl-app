#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
EXPO_CLI="$PROJECT_ROOT/node_modules/.bin/expo"

if [[ $# -gt 1 ]]; then
    echo "Usage: $0 [device-name-or-id]" >&2
    exit 2
fi

if ! command -v adb >/dev/null 2>&1; then
    echo "Error: adb was not found. Install Android Studio and add Android SDK platform-tools to PATH." >&2
    exit 1
fi

if [[ ! -x "$EXPO_CLI" ]]; then
    echo "Error: Expo CLI is missing. Install project dependencies first with: npm ci" >&2
    exit 1
fi

if [[ $# -eq 1 ]]; then
    exec "$EXPO_CLI" run:android --device "$1"
fi

exec "$EXPO_CLI" run:android --device
