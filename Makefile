# book-reviews — Makefile for common operations

.PHONY: help build up down logs test local-deploy vps-deploy validate clean

# Default target
help:
	@echo "book-reviews — Make targets"
	@echo ""
	@echo "  make build           Build Docker image"
	@echo "  make up              Start containers (local)"
	@echo "  make down            Stop containers"
	@echo "  make logs            View logs"
	@echo "  make test            Run local acceptance tests"
	@echo "  make local-deploy    Build, start, test, stop (full local cycle)"
	@echo "  make vps-deploy      Deploy to VPS (requires .env and SSH key)"
	@echo "  make validate        Run acceptance validation against deployed URL"
	@echo "  make clean           Remove containers, images, volumes"
	@echo ""

# Build Docker image
build:
	docker compose build

# Start local stack
up:
	docker compose up -d
	@echo "Waiting for health check..."
	@sleep 5
	@curl -f http://localhost/health && echo "✓ Health check passed" || (echo "✗ Health check failed" && exit 1)

# Stop local stack
down:
	docker compose down

# View logs
logs:
	docker compose logs -f

# Run local validation
test: up
	@echo "=== Running local acceptance tests ==="
	@curl -f http://localhost/ && echo "✓ Home page"
	@curl -f 'http://localhost/review.html?book=the-girls' && echo "✓ Review page"
	@curl -f http://localhost/editor.html && echo "✓ Editor page"
	@curl -f http://localhost/login.html && echo "✓ Login page"
	@curl -f http://localhost/assets/app.js && echo "✓ app.js"
	@curl -f http://localhost/assets/style.css && echo "✓ style.css"
	@curl -f http://localhost/assets/data.js && echo "✓ data.js"
	@echo "=== All local tests passed ==="
	@$(MAKE) down

# Full local deploy cycle
local-deploy: build test

# Deploy to VPS
vps-deploy:
	@if [ ! -f .env ]; then echo "ERROR: .env file not found. Copy .env.example to .env"; exit 1; fi
	./deploy.sh vps

# Validate deployed site
validate:
	./validate.sh https://book-reviews.shrimpdev.com

# Clean everything
clean:
	docker compose down -v --rmi all --remove-orphans 2>/dev/null || true
	docker image prune -f
	docker volume prune -f

# Show running containers
ps:
	docker compose ps

# Shell into container
shell:
	docker compose exec book-reviews sh