#!/bin/bash
# book-reviews — VPS Deployment Script
# Usage: ./deploy.sh [local|vps] [--dry-run]
#   local  - Build and test locally
#   vps    - Deploy to VPS (requires SSH key and .env on VPS)
#   --dry-run  - Show what would be done without executing

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_NAME="book-reviews"
VPS_HOST="${VPS_HOST:-163.176.214.179}"
VPS_USER="${VPS_USER:-ubuntu}"
VPS_PATH="/opt/${PROJECT_NAME}"
SSH_KEY="${SSH_KEY:-$HOME/projects/credentials/patrick_vps/ssh-key-2026-06-09.key}"

usage() {
    cat <<EOF
Usage: $0 [local|vps] [--dry-run]

Commands:
  local      Build image and test locally with docker-compose
  vps        Deploy to VPS at $VPS_HOST
  validate   Run acceptance checks against a running deployment

Options:
  --dry-run  Show commands without executing
  -h, --help Show this help

Environment variables (for VPS deploy):
  VPS_HOST     VPS IP/hostname (default: 163.176.214.179)
  VPS_USER     SSH user (default: ubuntu)
  SSH_KEY      Path to SSH private key
  DOMAIN       Domain name (default: book-reviews.shrimpdev.com)
EOF
}

DRY_RUN=false
COMMAND=""

for arg in "$@"; do
    case $arg in
        local|vps|validate)
            COMMAND="$arg"
            ;;
        --dry-run)
            DRY_RUN=true
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            echo "Unknown argument: $arg"
            usage
            exit 1
            ;;
    esac
done

if [ -z "$COMMAND" ]; then
    usage
    exit 1
fi

run() {
    if [ "$DRY_RUN" = true ]; then
        echo "[DRY-RUN] $*"
    else
        eval "$*"
    fi
}

# Load .env if exists (for local testing)
if [ -f "$SCRIPT_DIR/.env" ]; then
    set +u
    set -a
    source "$SCRIPT_DIR/.env"
    set +a
    set -u
fi

DOMAIN="${DOMAIN:-book-reviews.shrimpdev.com}"

case "$COMMAND" in
    local)
        echo "=== Local build and test ==="
        run "cd $SCRIPT_DIR && docker compose build"
        run "cd $SCRIPT_DIR && docker compose up -d"
        sleep 5
        run "curl -f http://localhost/health && echo 'Health check OK'"
        run "curl -f http://localhost/ && echo 'Home page OK'"
        run "curl -f 'http://localhost/review.html?book=the-girls' && echo 'Review page OK'"
        run "curl -f http://localhost/admin/reviews/new.html && echo 'Admin review page OK'"
        run "curl -f http://localhost/login.html && echo 'Login page OK'"
        run "cd $SCRIPT_DIR && docker compose logs --tail=20"
        run "cd $SCRIPT_DIR && docker compose down"
        ;;

    vps)
        echo "=== VPS Deployment to $VPS_USER@$VPS_HOST ==="
        
        # Check SSH key
        if [ ! -f "$SSH_KEY" ]; then
            echo "ERROR: SSH key not found at $SSH_KEY"
            exit 1
        fi
        
        # Check .env exists locally
        if [ ! -f "$SCRIPT_DIR/.env" ]; then
            echo "ERROR: .env file not found. Copy .env.example to .env and fill in values."
            exit 1
        fi
        
        # Create remote directory
        run "ssh -i $SSH_KEY $VPS_USER@$VPS_HOST 'sudo mkdir -p $VPS_PATH && sudo chown -R $VPS_USER:$VPS_USER $VPS_PATH'"
        
        # Sync project files (excluding .git, node_modules, .env)
        run "rsync -avz --delete -e \"ssh -i $SSH_KEY\" \
            --exclude '.git' --exclude 'node_modules' --exclude '.env' \
            --exclude '*.log' --exclude '__pycache__' \
            $SCRIPT_DIR/ $VPS_USER@$VPS_HOST:$VPS_PATH/"
        
        # Copy .env separately (with secure permissions)
        run "scp -i $SSH_KEY $SCRIPT_DIR/.env $VPS_USER@$VPS_HOST:$VPS_PATH/.env"
        run "ssh -i $SSH_KEY $VPS_USER@$VPS_HOST 'chmod 600 $VPS_PATH/.env'"
        
        # Deploy on VPS
        run "ssh -i $SSH_KEY $VPS_USER@$VPS_HOST 'cd $VPS_PATH && docker compose build && docker compose up -d'"
        
        # Wait and verify
        run "ssh -i $SSH_KEY $VPS_USER@$VPS_HOST 'sleep 10 && curl -f http://localhost/health && echo \"Health OK\"'"
        run "ssh -i $SSH_KEY $VPS_USER@$VPS_HOST 'curl -f http://localhost/ && echo \"Home OK\"'"
        
        echo "=== Deployment complete ==="
        echo "Site should be available at: https://$DOMAIN"
        echo "Check DNS: dig +short $DOMAIN"
        ;;

    validate)
        TARGET="${TARGET:-https://$DOMAIN}"
        echo "=== Acceptance Validation against $TARGET ==="
        
        # 1. Node check
        echo "[1/8] Node version check..."
        run "node --version && npm --version"
        
        # 2. HTTP 200 check
        echo "[2/8] HTTP 200 check..."
        run "curl -s -o /dev/null -w '%{http_code}' $TARGET/ | grep -q '^200$' && echo 'OK: Home page returns 200' || echo 'FAIL: Home page'"
        
        # 3. Review page
        echo "[3/8] Review page check..."
        run "curl -s -o /dev/null -w '%{http_code}' '$TARGET/review.html?book=the-girls' | grep -q '^200$' && echo 'OK: Review page returns 200' || echo 'FAIL: Review page'"
        
        # 4. Editor page
        echo "[4/8] Editor page check..."
        run "curl -s -o /dev/null -w '%{http_code}' $TARGET/admin/reviews/new.html | grep -q '^200$' && echo 'OK: Admin review page returns 200' || echo 'FAIL: Admin review page'"
        
        # 5. Static assets
        echo "[5/8] Static assets check..."
        run "curl -s -o /dev/null -w '%{http_code}' $TARGET/assets/app.js | grep -q '^200$' && echo 'OK: app.js' || echo 'FAIL: app.js'"
        run "curl -s -o /dev/null -w '%{http_code}' $TARGET/assets/style.css | grep -q '^200$' && echo 'OK: style.css' || echo 'FAIL: style.css'"
        run "curl -s -o /dev/null -w '%{http_code}' $TARGET/assets/data.js | grep -q '^200$' && echo 'OK: data.js' || echo 'FAIL: data.js'"
        
        # 6. DNS/HTTPS verification
        echo "[6/8] DNS/HTTPS verification..."
        run "curl -s -o /dev/null -w '%{http_code}' -I $TARGET/ | grep -q '^200$' && echo 'OK: HTTPS accessible' || echo 'FAIL: HTTPS'"
        run "curl -s -o /dev/null -w '%{http_code}' -I http://$DOMAIN/ 2>/dev/null | grep -q '^301$' && echo 'OK: HTTP redirects to HTTPS' || echo 'WARN: HTTP redirect not configured'"
        
        # 7. SSL certificate check
        echo "[7/8] SSL certificate check..."
        run "echo | openssl s_client -connect $DOMAIN:443 -servername $DOMAIN 2>/dev/null | openssl x509 -noout -dates && echo 'OK: Cert valid' || echo 'FAIL: Cert'"
        
        # 8. Health endpoint
        echo "[8/8] Health endpoint check..."
        run "curl -s -f $TARGET/health && echo 'OK: Health endpoint' || echo 'FAIL: Health endpoint'"
        
        echo "=== Validation complete ==="
        ;;
esac