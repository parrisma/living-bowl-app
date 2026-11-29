#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CONTAINER_NAME="living-bowl-dev"
IMAGE="living-bowl-dev:latest"
DOCKER_SOCKET="${DOCKER_SOCKET:-/var/run/docker.sock}"

if [ ! -S "$DOCKER_SOCKET" ]; then
    echo "Error: Docker socket not found at $DOCKER_SOCKET."
    echo "Ensure the host Docker daemon is running and available to this environment."
    exit 1
fi

if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
    echo "Image $IMAGE not found; building it..."
    bash "$SCRIPT_DIR/build-dev.sh"
else
    IMAGE_CREATED="$(docker image inspect --format '{{.Created}}' "$IMAGE")"
    DOCKERFILE_MTIME_NS="$(date --date="$(stat -c '%y' "$SCRIPT_DIR/Dockerfile.dev")" +%s%N)"
    IMAGE_CREATED_NS="$(date --date="$IMAGE_CREATED" +%s%N)"
    if [ "$DOCKERFILE_MTIME_NS" -gt "$IMAGE_CREATED_NS" ]; then
        echo "Dockerfile.dev is newer than $IMAGE; rebuilding it..."
        bash "$SCRIPT_DIR/build-dev.sh"
    fi
fi

DOCKER_SOCKET_GID="$(stat -c '%g' "$DOCKER_SOCKET")"
DOCKER_KVM_ARGS=()

if [ -c /dev/kvm ]; then
    KVM_GID="$(stat -c '%g' /dev/kvm)"
    DOCKER_KVM_ARGS+=(--device /dev/kvm --group-add "$KVM_GID")
fi

if docker container inspect "$CONTAINER_NAME" >/dev/null 2>&1; then
    echo "Removing existing container $CONTAINER_NAME..."
    docker rm --force "$CONTAINER_NAME" >/dev/null
fi

docker run -d \
    --name "$CONTAINER_NAME" \
    --mount "type=bind,source=$PROJECT_ROOT,target=/home/app" \
    --mount "type=volume,source=living-bowl-node-modules,target=/home/app/node_modules" \
    --mount "type=bind,source=$DOCKER_SOCKET,target=/var/run/docker.sock" \
    --group-add "$DOCKER_SOCKET_GID" \
    "${DOCKER_KVM_ARGS[@]}" \
    -p "${EXPO_PORT:-8081}:8081" \
    "$IMAGE"

if [ "$#" -gt 0 ]; then
    docker exec -it "$CONTAINER_NAME" "$@"
else
    echo "Container is running: $CONTAINER_NAME"
    echo "Attach with VS Code: Dev Containers: Attach to Running Container..."
    echo "Then run the one-time setup: bash docker/setup-project.sh"
fi
