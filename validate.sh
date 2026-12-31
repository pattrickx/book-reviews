#!/bin/bash
# book-reviews — Independent Acceptance Validation Script
# Runs all acceptance checks against a deployed instance
# Usage: ./validate.sh [URL]  (defaults to https://book-reviews.shrimpdev.com)

set -euo pipefail

TARGET="${1:-https://book-reviews.shrimpdev.com}"
DOMAIN=$(echo "$TARGET" | sed -E 's|^https?://([^/]+).*|\1|')

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

PASS=0
FAIL=0
WARN=0

check() {
    local name="$1"
    local cmd="$2"
    echo -n "  $name... "
    if eval "$cmd" >/dev/null 2>&1; then
        echo -e "${GREEN}PASS${NC}"
        PASS=$((PASS + 1))
        return 0
    else
        echo -e "${RED}FAIL${NC}"
        FAIL=$((FAIL + 1))
        return 1
    fi
}

warn() {
    local name="$1"
    local cmd="$2"
    echo -n "  $name... "
    if eval "$cmd" >/dev/null 2>&1; then
        echo -e "${GREEN}PASS${NC}"
        PASS=$((PASS + 1))
    else
        echo -e "${YELLOW}WARN${NC}"
        WARN=$((WARN + 1))
    fi
}

echo "========================================="
echo "  book-reviews Acceptance Validation"
echo "  Target: $TARGET"
echo "  Domain: $DOMAIN"
echo "========================================="
echo

# 1. Node.js environment check
echo "1. Environment Checks"
check "Node.js available" "command -v node"
check "npm available" "command -v npm"
check "curl available" "command -v curl"
check "openssl available" "command -v openssl"
check "dig available" "command -v dig"
check "docker available" "command -v docker"
echo

# 2. DNS Resolution
echo "2. DNS Resolution"
# DNS só aplica-se a alvo de nome de host (IP/localhost não têm registro A).
if echo "$DOMAIN" | grep -qE '^[0-9]{1,3}(\.[0-9]{1,3}){3}$|^localhost$|^127\.0\.0\.1$'; then
    warn "A record (skip: alvo é IP/localhost)" "true"
else
    check "A record resolves" "dig +short $DOMAIN A | grep -q '.'"
fi
# Mesma regra: IP/localhost não tem registro CNAME/A próprio.
if echo "$DOMAIN" | grep -qE '^[0-9]{1,3}(\.[0-9]{1,3}){3}$|^localhost$|^127\.0\.0\.1$'; then
    warn "CNAME or A record exists (skip: alvo é IP/localhost)" "true"
else
    check "CNAME or A record exists" "dig +short $DOMAIN | grep -q '.'"
fi
echo

# 3. HTTP/HTTPS Connectivity
echo "3. HTTP/HTTPS Connectivity"
check "HTTPS accessible" "curl -s -f -I $TARGET/ | head -1 | grep -q '200'"
warn "HTTP redirects to HTTPS" "curl -s -f -I http://$DOMAIN/ 2>/dev/null | head -1 | grep -q '301'"
check "Health endpoint responds" "curl -s -f $TARGET/health | grep -q 'healthy'"
echo

# 4. Page Load Checks (HTTP 200)
echo "4. Page Load Checks"
check "Home page (/) loads" "curl -s -f $TARGET/ | grep -q 'Livrinho'"
check "Review page loads" "curl -s -f '$TARGET/review.html?book=the-girls' | grep -q 'The Girls'"
check "Admin review page loads" "curl -s -f $TARGET/admin/reviews/new.html | grep -q 'Escrever review'"
check "Login page loads" "curl -s -f $TARGET/login.html | grep -q 'Entrar'"
echo

# 5. Static Asset Checks
echo "5. Static Assets"
check "app.js loads" "curl -s -f $TARGET/assets/app.js | grep -q 'Livrinho'"
check "style.css loads" "curl -s -f $TARGET/assets/style.css | grep -q 'rosinha'"
check "review-meta.js loads" "curl -s -f $TARGET/assets/review-meta.js | grep -q 'LivrinhoMeta'"
echo

# 6. SSL/TLS Certificate Validation
echo "6. SSL/TLS Certificate"
check "Certificate valid (not expired)" "echo | openssl s_client -connect $DOMAIN:443 -servername $DOMAIN 2>/dev/null | openssl x509 -noout -checkend 0"
check "Certificate matches domain" "echo | openssl s_client -connect $DOMAIN:443 -servername $DOMAIN 2>/dev/null | openssl x509 -noout -subject | grep -q $DOMAIN"
check "TLS 1.2+ supported" "echo | openssl s_client -connect $DOMAIN:443 -servername $DOMAIN -tls1_2 2>/dev/null | grep -q 'Protocol'"
warn "HSTS header present" "curl -s -f -I $TARGET/ | grep -qi 'strict-transport-security'"
echo

# 7. Security Headers
echo "7. Security Headers"
check "X-Content-Type-Options: nosniff" "curl -s -f -I $TARGET/ | grep -qi 'x-content-type-options: nosniff'"
check "X-Frame-Options: DENY" "curl -s -f -I $TARGET/ | grep -qi 'x-frame-options: deny'"
check "X-XSS-Protection present" "curl -s -f -I $TARGET/ | grep -qi 'x-xss-protection'"
check "Referrer-Policy present" "curl -s -f -I $TARGET/ | grep -qi 'referrer-policy'"
check "Content-Security-Policy present" "curl -s -f -I $TARGET/ | grep -qi 'content-security-policy'"
echo

# 8. Content Validation (Spot checks)
echo "8. Content Validation"
check "Home page has carousel" "curl -s -f $TARGET/ | grep -q 'carousel-slides'"
check "Home page has recent books grid" "curl -s -f $TARGET/ | grep -q 'recent-grid'"
check "Review page has affiliate links with rel=sponsored" "curl -s -f '$TARGET/review.html?book=the-girls' | grep -q 'rel=\"sponsored nofollow noopener\"'"
check "Admin review page has form fields" "curl -s -f $TARGET/admin/reviews/new.html | grep -q 'data-modo=\"novo\"'"
check "Login page has form" "curl -s -f $TARGET/login.html | grep -q 'login-form'"
echo

# 9. Performance/Basic Checks
echo "9. Basic Performance"
check "Response time < 5s (home)" "timeout 5 curl -s -f $TARGET/ >/dev/null"
check "Gzip compression enabled" "curl -s -f -H 'Accept-Encoding: gzip' -I $TARGET/ | grep -qi 'content-encoding: gzip'"
echo

# 10. Desktop/Mobile Responsive Check (via viewport meta)
echo "10. Responsive Design"
check "Viewport meta tag present" "curl -s -f $TARGET/ | grep -q 'viewport'"
echo

# Summary
echo "========================================="
echo "  Validation Summary"
echo "========================================="
echo -e "  ${GREEN}Passed: $PASS${NC}"
echo -e "  ${RED}Failed: $FAIL${NC}"
echo -e "  ${YELLOW}Warnings: $WARN${NC}"
echo "========================================="

if [ $FAIL -gt 0 ]; then
    echo -e "${RED}VALIDATION FAILED${NC} - $FAIL critical checks failed"
    exit 1
elif [ $WARN -gt 0 ]; then
    echo -e "${YELLOW}VALIDATION PASSED WITH WARNINGS${NC} - $WARN non-critical issues"
    exit 0
else
    echo -e "${GREEN}ALL CHECKS PASSED${NC}"
    exit 0
fi