---
name: knowledge-base
description: Search the Ngertiin knowledge base, report a bad knowledge chunk, or contribute reusable knowledge through the canonical team REST API.
---

# Ngertiin knowledge base

Use the bundled API script. Queries, titles and submitted text go to OpenAI for
embeddings. Keep secrets and private customer details out of both queries and
contributions. Team members can search shared contributions.

```bash
SCRIPT=skills/knowledge-base/scripts/knowledge-api.sh
bash "$SCRIPT" "$TEAM" search '{"query":"How do I rotate an EKS credential?","top_k":5}'
bash "$SCRIPT" "$TEAM" issues @/tmp/knowledge-issue.json
bash "$SCRIPT" "$TEAM" contributions @/tmp/knowledge-entry.json
```

Team routes

- `POST /teams/{teamId}/knowledge/search`
  - `{ "query": string, "top_k"?: number }`
  - Use 1–1600 characters and 1–50 results. Read `results[].chunk_id` for reports.
- `POST /teams/{teamId}/knowledge/issues`
  - `{ "type": "outdated"|"incorrect"|"missing", "chunk_id": string, "detail": string }`
  - Include the result UUID and up to 4000 characters of detail.
- `POST /teams/{teamId}/knowledge/contributions`
  - `{ "title": string, "content": string, "tags"?: string[] }`
  - Limit the title to 200 characters, content to 32000 and tags to 24 of 64 characters each.

Search first. Contribute only reusable information that stands on its own.
New content may take a moment to appear. If the service is unavailable, tell
the user and avoid retrying a contribution that may already have succeeded.
