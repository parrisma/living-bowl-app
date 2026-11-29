#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
PORT=8081
PORT_FILTER="( sport = :$PORT )"
URL="http://localhost:$PORT/"
EXPO_CLI="$PROJECT_ROOT/node_modules/.bin/expo"
ACTION="${1:-start}"

if [[ $# -gt 1 || ( "$ACTION" != start && "$ACTION" != stop ) ]]; then
    echo "Usage: $0 [start|stop]" >&2
    exit 2
fi

if ! command -v ss >/dev/null 2>&1; then
    echo "Error: ss is required to manage the test app on port $PORT." >&2
    exit 1
fi

stop_server() {
    local listener_rows
    local process_cwd
    local process_args
    local pid
    local -a listener_pids

    listener_rows="$(ss -H -ltnp "$PORT_FILTER")"
    if [[ -z "$listener_rows" ]]; then
        echo "No test app is listening on port $PORT."
        return
    fi

    mapfile -t listener_pids < <(
        printf '%s\n' "$listener_rows" |
            sed -nE 's/.*pid=([0-9]+),.*/\1/p' |
            sort -u
    )

    if [[ ${#listener_pids[@]} -eq 0 ]]; then
        echo "Error: Port $PORT is in use, but its process could not be identified." >&2
        return 1
    fi

    for pid in "${listener_pids[@]}"; do
        if ! kill -0 "$pid" 2>/dev/null; then
            continue
        fi

        process_cwd="$(readlink -f "/proc/$pid/cwd" 2>/dev/null || true)"
        process_args="$(tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null || true)"

        if [[ "$process_cwd" != "$PROJECT_ROOT" ||
            "$process_args" != *"$PROJECT_ROOT/node_modules/.bin/expo"* ||
            "$process_args" != *"start --web"* ]]; then
            echo "Error: Port $PORT is held by a process that is not this project's Expo web server (PID $pid)." >&2
            return 1
        fi

        echo "Stopping existing Expo web server (PID $pid)..."
        kill -TERM "$pid"
    done

    for _ in {1..20}; do
        if [[ -z "$(ss -H -ltn "$PORT_FILTER")" ]]; then
            echo "Stopped test app on port $PORT."
            return
        fi
        sleep 0.5
    done

    echo "Error: The existing server did not release port $PORT." >&2
    return 1
}

if [[ "$ACTION" == stop ]]; then
    stop_server
    exit
fi

for command_name in node curl; do
    if ! command -v "$command_name" >/dev/null 2>&1; then
        echo "Error: $command_name is required to start the test app." >&2
        exit 1
    fi
done

if [[ ! -x "$EXPO_CLI" ]]; then
    echo "Error: Expo CLI is missing. Install project dependencies with: npm ci" >&2
    exit 1
fi

stop_server

echo "Starting Expo web app on port $PORT..."
"$EXPO_CLI" start --web --host lan --port "$PORT" &
server_pid=$!

cleanup() {
    if kill -0 "$server_pid" 2>/dev/null; then
        kill -TERM "$server_pid" 2>/dev/null || true
        wait "$server_pid" 2>/dev/null || true
    fi
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

ready=false
for _ in {1..60}; do
    if curl --noproxy '*' --fail --silent --show-error --max-time 2 "$URL" >/dev/null 2>&1; then
        ready=true
        break
    fi

    if ! kill -0 "$server_pid" 2>/dev/null; then
        if wait "$server_pid"; then
            echo "Error: Expo exited before the app became available." >&2
            exit 1
        else
            status=$?
            echo "Error: Expo exited with status $status before the app became available." >&2
            exit "$status"
        fi
    fi

    sleep 1
done

if [[ "$ready" != true ]]; then
    echo "Error: The app did not respond at $URL within 60 seconds." >&2
    exit 1
fi

echo "Test app is ready at $URL"
echo "VS Code forwards port $PORT and opens the Simple Browser preview."
if wait "$server_pid"; then
    exit 0
else
    status=$?
    if [[ "$status" -eq 143 ]]; then
        echo "Test app stopped."
        exit 0
    fi
    exit "$status"
fi
