#!/bin/sh
# book-reviews — Docker entrypoint (O2)
# Responsável por: config do nginx a partir do template, obtenção/renovação do
# certificado Let's Encrypt (webroot), geração do bloco HTTPS, reload do nginx
# sem reiniciar o container e fallback HTTP quando não houver cert.
set -eu

DOMAIN="${DOMAIN:-book-reviews.shrimpdev.com}"
EMAIL="${CERTBOT_EMAIL:-admin@shrimpdev.com}"
STAGING="${CERTBOT_STAGING:-0}"
WEBROOT="${WEBROOT:-/var/www/certbot}"
LIVE="${LIVE:-/etc/letsencrypt/live/$DOMAIN}"
# CI / estático sem backend: sem upstream "backend", nginx -t falha (host not
# found) e o container nunca sobe. Nesse caso servimos HTTP-only sem HTTPS.
if [ "${NO_BACKEND:-0}" = "1" ]; then
    echo "=== book-reviews entrypoint (NO_BACKEND=1: HTTP-only, sem backend) ==="
    mkdir -p /tmp/nginx/conf.d
    cp /etc/nginx/nginx.conf.template /tmp/nginx/nginx.conf.template
    # A config final (upstream/proxy removidos) vai para /tmp/nginx/nginx.conf,
    # que é o que o nginx carrega (-c abaixo). O template fica intacto.
    # sem backend, não há upstream "backend": remove o bloco e as refs /api/,
    # senão nginx -t aborta com "host not found in upstream".
    python3 - <<'PY'
import re
p = "/tmp/nginx/nginx.conf.template"
s = open(p).read()
s = re.sub(r"upstream backend \{[^}]*\};\n", "", s)
s = re.sub(r"proxy_pass http://backend:8000;", "# proxy_pass removido (NO_BACKEND)", s)
s = re.sub(r"    location = /api/auth/login \{.*?\n        \}\n", "", s, flags=re.S)
s = re.sub(r"    location /api/ \{.*?\n        \}\n", "", s, flags=re.S)
open("/tmp/nginx/nginx.conf", "w").write(s)
PY
    cp /etc/nginx/conf.d/00-zones.conf /tmp/nginx/conf.d/00-zones.conf 2>/dev/null || true
    # Sem backend o upstream "backend" (00-zones.conf) quebra o nginx -t e o
    # default.conf da imagem (server_name localhost) vence o nosso server e
    # escapa os headers. Removemos os dois: não são config do app.
    grep -v -E '^\s*upstream backend|^\s*server book-reviews-backend' \
        /etc/nginx/conf.d/00-zones.conf > /tmp/nginx/conf.d/00-zones.conf 2>/dev/null \
        || cp /etc/nginx/conf.d/00-zones.conf /tmp/nginx/conf.d/00-zones.conf
    rm -f /etc/nginx/conf.d/default.conf /tmp/nginx/conf.d/default.conf 2>/dev/null || true
    # nginx -t com a config limpa
    if ! nginx -t -c /tmp/nginx/nginx.conf 2>/tmp/nginx-t.err; then
        echo "ERRO: nginx -t falhou (NO_BACKEND):"; cat /tmp/nginx-t.err; exit 1
    fi
    echo "Config: /tmp/nginx/nginx.conf (HTTP-only)"
    exec nginx -c /tmp/nginx/nginx.conf -g 'daemon off;'
fi
# O2: com rootfs read_only, /var/www/certbot e /etc/letsencrypt precisam ser
# volumes (ou tmpfs). Se não forem, escrevemos em /tmp e ajustamos caminhos.
: "${WEBROOT:=/var/www/certbot}"

echo "=== book-reviews entrypoint ==="
echo "Domain: $DOMAIN"
echo "Email: $EMAIL"
echo "Staging: $STAGING"

# 0/1. Config do nginx: template (só server blocks) + zones em conf.d/00-zones.conf
# Com rootfs read_only, não podemos escrever em /etc/nginx nem /var/www; aí a
# config vai para /tmp/nginx (tmpfs) e o certbot cai em /tmp.
if mkdir -p /etc/nginx/conf.d "$WEBROOT" /etc/letsencrypt 2>/dev/null; then
    envsubst '${DOMAIN}' < /etc/nginx/nginx.conf.template > /etc/nginx/nginx.conf
    NGINX_CONF=/etc/nginx/nginx.conf
    CONF_DIR=/etc/nginx/conf.d
    echo "Config: /etc/nginx/nginx.conf (filesystem gravável)"
else
    echo "AVISO: rootfs read_only/sem volumes; usando /tmp/nginx (modo HTTP-only para cert)."
    WEBROOT=/tmp/certbot
    LIVE=/tmp/letsencrypt/live/$DOMAIN
    mkdir -p /tmp/nginx/conf.d "$WEBROOT" /tmp/letsencrypt
    cp /etc/nginx/nginx.conf.template /tmp/nginx/nginx.conf.template
    envsubst '${DOMAIN}' < /tmp/nginx/nginx.conf.template > /tmp/nginx/nginx.conf
    NGINX_CONF=/tmp/nginx/nginx.conf
    CONF_DIR=/tmp/nginx/conf.d
    # O include do template é a CAMINHO ABSOLUTO /etc/nginx/conf.d/*.conf, então
    # copiamos também os zones E removemos o default.conf do nginx:alpine ali,
    # senão o server default (IPv4, sem /health) vence o nosso (IPv6).
    rm -f /etc/nginx/conf.d/default.conf 2>/dev/null || true
    cp /etc/nginx/conf.d/00-zones.conf /tmp/nginx/conf.d/00-zones.conf 2>/dev/null || true
fi
# Remove a config default do nginx:alpine (não inclui 00-zones.conf)
rm -f "$CONF_DIR/default.conf" 2>/dev/null || true
# Sanidade: testa a CONFIG GERADA, não a default do nginx:alpine
if ! nginx -t -c "$NGINX_CONF" 2>/tmp/nginx-t.err; then
    echo "ERRO: nginx -t falhou na config gerada ($NGINX_CONF):"
    cat /tmp/nginx-t.err
    exit 1
fi

# 2. Garanta que o bloco HTTPS não duplica se já existir
rm -f /etc/nginx/conf.d/https.conf 2>/dev/null || true
HTTPS_CONF="$CONF_DIR/https.conf"
rm -f "$HTTPS_CONF" 2>/dev/null || true

write_https_conf() {
    # Parâmetros do TLS vêm de env (TLS_MIN_VERSION/TLS_CIPHERS) para não
    # depender de /etc/letsencrypt/options-ssl-nginx.conf (não instalado).
    # https.conf (no mesmo dir do nginx.conf gerado; incluído pelo `include conf.d/*.conf`)
    cat > "$HTTPS_CONF" <<EOF
# HTTPS server — gerado por docker-entrypoint.sh em $(date -u +%FT%TZ)
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name $DOMAIN;

    ssl_certificate     $LIVE/fullchain.pem;
    ssl_certificate_key $LIVE/privkey.pem;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers off;
    ssl_session_cache shared:SSL:10m;
    ssl_session_timeout 1d;
    ssl_session_tickets off;
    add_header Strict-Transport-Security "max-age=31536000" always;

    # Security headers (idênticas ao HTTP)
    server_tokens off;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;

    if ($bad_bot) {
        return 444;
    }

    limit_req zone=general burst=50 nodelay;

    gzip on;
    gzip_vary on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml application/rss+xml;
    gzip_min_length 256;

    root /usr/share/nginx/html;
    index index.html;

    location /.well-known/acme-challenge/ {
        root $WEBROOT;
        allow all;
    }

    location = /health {
        access_log off;
        default_type text/plain;
        return 200 "healthy\n";
    }

    # Restauro do domínio removido (book-reviews.shrimpdev.com): não servido.
    # Garante 404 mesmo com o arquivo no root (bind mount da produção).
    location = /sitemap-book-reviews.xml {
        return 404;
    }

    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        try_files \$uri =404;
    }

    location / {
        try_files \$uri \$uri/ \$uri.html =404;
    }

    location /reviews/ {
        try_files \$uri \$uri/ /review.html =404;
    }

    location /login {
        try_files \$uri \$uri/ /login.html =404;
    }

    location ~ /\. {
        deny all;
    }
}
EOF
}

write_http_conf_redirect() {
    # HTTP: ACME + redirect para HTTPS quando há cert válido; senão serve em 80.
    if [ -f "$LIVE/fullchain.pem" ]; then
        NGINX_CONF="$NGINX_CONF" python3 - <<'PY'
import os, re, sys
p = os.environ['NGINX_CONF']
s = open(p).read()
# injeta redirect logo após o server_name do domínio (só se ainda não houver)
if re.search(r'return 301 https://', s):
    sys.exit(0)
s2 = re.sub(r'(server_name[^\n]*\n)',
            lambda m: m.group(1) + '    return 301 https://$host$request_uri;\n',
            s, count=1)
if s2 == s:
    sys.exit('server_name não encontrado no template')
open(p, 'w').write(s2)
PY
    fi
}

# 3. Obter certificado se necessário (ACME via webroot, nginx já no ar)
ensure_cert() {
    if [ -f "$LIVE/fullchain.pem" ]; then
        echo "Certificado existente em $LIVE"
        return 0
    fi
    echo "Sem certificado — iniciando nginx HTTP para ACME (webroot)"
    nginx -c "$NGINX_CONF" -g 'daemon off;' &
    NGINX_PID=$!
    ok=0
    for i in $(seq 1 10); do
        if curl -sf -o /dev/null http://127.0.0.1/health; then ok=1; break; fi
        sleep 1
    done
    if [ "$ok" != "1" ]; then
        echo "ERRO: nginx não subiu para ACME; abortando tentativa de cert."
        kill $NGINX_PID 2>/dev/null || true
        wait $NGINX_PID 2>/dev/null || true
        return 1
    fi
    ARGS="certonly --webroot -w $WEBROOT --non-interactive --agree-tos --email $EMAIL -d $DOMAIN --keep-until-expiring"
    if [ "$STAGING" = "1" ]; then ARGS="$ARGS --staging"; echo "Usando Let's Encrypt STAGING"; fi
    if certbot $ARGS; then
        echo "Certificado obtido"
        return 0
    fi
    echo "ATENÇÃO: certbot falhou (DNS/80/verificação?); seguindo em HTTP only."
    kill $NGINX_PID 2>/dev/null || true
    wait $NGINX_PID 2>/dev/null || true
    return 1
}

if ensure_cert; then
    write_https_conf
    write_http_conf_redirect
else
    echo "Modo HTTP only (sem HTTPS até DNS/porta 80 estarem corretos)."
fi

# 4. Renovação diária: certbot webroot + reload do nginx (mesmo container)
# Só instala cron se o filesystem for gravável (rootfs read_only sem volume).
CRON_OK=0
if command -v crond >/dev/null 2>&1 && mkdir -p /etc/crontabs 2>/dev/null \
   && touch /etc/crontabs/root 2>/dev/null; then
    CRON_OK=1
    cat > /etc/crontabs/root <<EOF
17 3 * * * certbot renew --quiet --webroot -w $WEBROOT --deploy-hook 'nginx -s reload' || true
EOF
    crond -b -L /dev/stdout
else
    echo "crond indisponível/ou rootfs read-only; renovação manual: certbot renew --webroot -w $WEBROOT && nginx -s reload"
fi

echo "=== Starting nginx ==="
exec nginx -c "$NGINX_CONF" -g 'daemon off;'