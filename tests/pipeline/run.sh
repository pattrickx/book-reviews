#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
name="pipeline-harness-$(openssl rand -hex 6)"
cleanup(){ docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM
# Build harness image only; nested Docker runs inside its isolated dind daemon.
docker build -t "$name" -f tests/pipeline/Dockerfile tests/pipeline
docker run --privileged --name "$name" --hostname instance-20260610-1814 \
  -v "$PWD:/repo:ro" "$name" "$@"
