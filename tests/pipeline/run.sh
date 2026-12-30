#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
name="pipeline-harness-$(openssl rand -hex 6)"
image_dir=$(mktemp -d "${TMPDIR:-/tmp}/pipeline-images.XXXXXX")
cleanup(){ rm -rf "$image_dir"; }
trap cleanup EXIT INT TERM
# Seed isolated dind with cached images; nested builds need no image pulls.
docker save nginx:alpine python:3.12-alpine -o "$image_dir/base-images.tar"
docker build -t "$name" -f tests/pipeline/Dockerfile tests/pipeline
docker run --rm --privileged --hostname instance-20260610-1814 \
  -v "$PWD:/repo:ro" -v "$image_dir:/seed:ro" "$name" "$@"
