#!/bin/sh
set -eu
 dockerd-entrypoint.sh >/tmp/dockerd.log 2>&1 &
for i in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 1; done
docker info >/dev/null
docker load -i /seed/base-images.tar
exec python3 /harness/runner.py "$@"
