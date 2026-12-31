# book-reviews — Static site with Nginx + HTTPS
# Multi-stage: build (optional) + runtime nginx

FROM nginx:alpine AS runtime

# Install certbot and dependencies for ACME challenge
RUN apk add --no-cache certbot certbot-nginx openssl curl

# Copy nginx config (will be templated at runtime via entrypoint)
COPY nginx.conf /etc/nginx/nginx.conf.template
# zones (map/limit_req_zone) must exist in /etc/nginx/conf.d/ before nginx starts
COPY nginx-zones.conf /etc/nginx/conf.d/00-zones.conf

# Copy static site files
COPY index.html /usr/share/nginx/html/
COPY review.html /usr/share/nginx/html/
COPY login.html /usr/share/nginx/html/
COPY assets/ /usr/share/nginx/html/assets/
COPY admin/ /usr/share/nginx/html/admin/
COPY robots.txt /usr/share/nginx/html/robots.txt
COPY assets/sitemap.xml /usr/share/nginx/html/sitemap.xml
# sitemap-book-reviews.xml NÃO é copiado para a imagem: fica só no repositório
# como caminho de restauro (domínio removido por decisão do Patrick).
COPY SPEC-MVP.md /usr/share/nginx/html/SPEC-MVP.md

# Copy entrypoint script for runtime configuration
COPY docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh

# Expose ports
EXPOSE 80 443

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD curl -f http://localhost/health || exit 1

ENTRYPOINT ["/docker-entrypoint.sh"]
CMD ["nginx", "-g", "daemon off;"]
