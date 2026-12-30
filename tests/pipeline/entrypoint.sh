#!/bin/sh
set -eu
dockerd-entrypoint.sh >/tmp/dockerd.log 2>&1 &
dockerd_pid=$!
ready=0
for i in $(seq 1 60); do
  if docker info >/dev/null 2>&1; then ready=1; break; fi
  if ! kill -0 "$dockerd_pid" 2>/dev/null; then break; fi
  sleep 1
done
if [ "$ready" -ne 1 ]; then
  echo 'Docker-in-Docker failed to initialize; dockerd startup log follows:' >&2
  if [ -r /tmp/dockerd.log ]; then cat /tmp/dockerd.log >&2; else echo 'startup log unavailable' >&2; fi
  exit 1
fi
docker load -i /seed/base-images.tar
exec python3 /harness/runner.py "$@"
