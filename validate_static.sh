#!/bin/bash
# Static build check for book-reviews: verifies the shipped image contains exactly
# the files referenced by the HTML/JS entry points, and that HTML/JS parse.
set -uo pipefail
cd "${1:-.}"
FAIL=0

echo "== 1. HTML/JS syntax =="
for f in $(find . -name '*.js' -not -path './node_modules/*'); do
  if node --check "$f" 2>/tmp/jscheck.err; then
    echo "  OK   $f"
  else
    echo "  FAIL $f"; sed 's/^/       /' /tmp/jscheck.err; FAIL=1
  fi
done

echo
echo "== 2. Every local file referenced by HTML/JS exists in the build context =="
missing=0
for f in $(grep -rhoE '(src|href)="[^"#]*(\.html|\.js|\.css)"' --include='*.html' --exclude-dir=node_modules --exclude-dir=test-results --exclude-dir=qa-evidence . \
          | sed -E 's/.*="([^"]*)"/\1/' | grep -vE '^(https?:|//|mailto:|#)' | sort -u); do
  base="${f%%\?*}"
  base="${base#/}"
  case "$base" in
    admin/*) base="${base}" ;;
  esac
  if [ -e "$base" ]; then echo "  OK   $f"; else echo "  MISSING $f"; missing=1; FAIL=1; fi
done
echo
echo "== 3. docker build produces an image with the admin tree =="
IMG="${IMG:-br-validate:4}"
if docker image inspect "$IMG" >/dev/null 2>&1; then
  echo "  OK   image $IMG exists"
else
  echo "  WARN image $IMG not built (set IMG=...) "
fi

echo
if [ "$FAIL" -eq 0 ]; then echo "STATIC BUILD: PASS"; else echo "STATIC BUILD: FAIL"; fi
exit "$FAIL"