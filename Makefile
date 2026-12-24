# RestaurantOS: developer entry points. `make` lists every target.
SHELL := /usr/bin/env bash
.DEFAULT_GOAL := help

PORT ?= 3000

.PHONY: help test sanitize seed start clean

help: ## Show this help
	@awk 'BEGIN {FS = ":.*##"; printf "\nUsage: make \033[36m<target>\033[0m\n\n"} /^[a-zA-Z0-9_-]+:.*##/ { printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

test: ## Run the whole test suite (node:test, in-memory, no network)
	npm test

sanitize: ## Scan committable files for credentials, cloud identifiers and em/en dashes
	@scripts/check-sanitization.sh

seed: ## Seed the demo data (super admin, Tandoori Nights tenant, menu, driver)
	node scripts/seed.js

start: ## Start the API and web UI on http://localhost:$(PORT)
	PORT=$(PORT) node src/server.js

clean: ## Remove local runtime data
	rm -f data/restaurant-os.json
