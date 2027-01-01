# Team Knowledge on MongoDB Vector Search

The API stores chunks and reports in its existing MongoDB database. Use a replica set with transactions and Vector Search. The default MongoDB 8.0 development image alone cannot serve these queries. Keep existing data volumes on their current database until a migration is planned.

## Enable a prepared deployment

1. Configure the server's existing `MONGODB_URI` and `MONGODB_DB`. Run `bun run setup:knowledge` from `apps/server` with permission to create indexes. The command can be repeated. It waits for the vector index to become queryable.
2. Supply `OPENAI_API_KEY` to the API process. The client and the database containers do not need it. Search queries and contribution titles and text go to OpenAI for billable `text-embedding-3-small` embeddings. Tags, issue reports, workspace tokens and team identifiers stay out of the embedding request.
3. Search from the team's Knowledge screen. An absent key or unavailable index returns HTTP 503 before an embedding call. Newly saved documents may take a moment to appear. The index is specific to the model and its 1536 dimensions.

No Zeabur key or automatic import is used. Existing external documents need a separate authorized export and re-embedding.

## Disposable Linux check

This recipe starts an authenticated, single-member MongoDB 8.3 replica and a separate Community Search process. It publishes the database only on loopback. Use a new Compose project with fresh volumes. Run from the repository root with Docker Compose and OpenSSL installed.

```sh
export COMPOSE_PROJECT_NAME="knowledge-$(openssl rand -hex 5)"
export KNOWLEDGE_DB_PORT=27027
export KNOWLEDGE_DB_PASSWORD="$(openssl rand -hex 32)"
export MONGO_ROOT_PASSWORD="$(openssl rand -hex 32)"
docker compose -f deploy/knowledge/compose.yml up -d --wait
export MONGODB_URI="mongodb://knowledge:${KNOWLEDGE_DB_PASSWORD}@127.0.0.1:${KNOWLEDGE_DB_PORT}/?authSource=admin&directConnection=true"
export MONGODB_DB=ngertiin_knowledge_test
export NODE_ENV=development
(cd apps/server && bun --no-env-file scripts/setup-knowledge.ts)
```

Wait for the search process to initialize if the first setup attempt reports it is unavailable. For a remote Docker host, forward this loopback port over SSH and run setup and both probes on the development machine. Keep the OpenAI key there.

The first probe uses an exported `OPENAI_API_KEY` and deletes its own synthetic documents. The second reads the existing key in the repository root's ignored `.env` and signs a disposable Rune client into a private HTTPS API. Both make real embedding requests. The account and team from the second check remain in the disposable volumes until teardown.

```sh
(cd apps/server && bun --no-env-file scripts/probe-knowledge.ts)
bun --no-env-file apps/desktop-rune/scripts/knowledge.ts --live
```

Remove only this disposable project's volumes from the original shell on the Docker host.

```sh
docker compose -f deploy/knowledge/compose.yml down --volumes
unset COMPOSE_PROJECT_NAME MONGO_ROOT_PASSWORD KNOWLEDGE_DB_PASSWORD KNOWLEDGE_DB_PORT MONGODB_URI MONGODB_DB
```
