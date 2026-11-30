.PHONY: install dev api check build
install:
	bun install --frozen-lockfile

dev:
	bun run dev

api:
	bun run dev:api

check:
	bun run check

build:
	bun run build
