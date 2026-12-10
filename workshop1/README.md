# Workshop 1 — RAG & Data Ingestion

> Get your data ready for your RAG. Sets up the job pipeline that powers data ingestion, which every later workshop depends on. In this workshop, you first copy the static files (policies, rules, etc.) from local to Azure Blob Storage during initialization. The files are then chunked, embedded, and pushed to Azure Cosmos DB as vectors for vector search.

## Overview

| Field | Details |
|-------|---------|
| Topic | RAG + data ingestion pipeline |
| Goals | Configure credentials, load KB files into Cosmos DB, start the chunking pipeline |
| Prerequisites | Node.js, npm, Azure Functions Core Tools (`func`), `prototype` skill, `pstack` plugin, your assigned group number |
| Status | TBD |

**You will learn:** RAG · Chunking methods · Hybrid Retrieval · System Prompt · Context Engineering · Reranking · Grounding · Hallucination Reduction

## Prerequisites

Install Azure Functions Core Tools (`func`):

```bash
npm install -g azure-functions-core-tools@4 --unsafe-perm true
```

Install the skills/plugins used in Workshops 5 and 6. Do it now so later workshops need no setup.

### Prototype skill ([mattpocock/skills](https://github.com/mattpocock/skills/blob/main/skills/engineering/prototype/SKILL.md))

Option A, Claude Code plugin (auto-updates):

```bash
claude plugin install mattpocock-skills@claude-plugins-official
```

Option B, copy editable skills into your project via [skills.sh](https://skills.sh/mattpocock/skills). Pick **one** option, not both (duplicates every skill):

```bash
npx skills@latest add mattpocock/skills
```

When asked which skills to take, include `prototype`.

### pstack plugin ([cursor/plugins](https://github.com/cursor/plugins/tree/main/pstack))

Inside Claude Code:

```text
/plugin marketplace add cursor/plugins
/plugin install pstack@cursor-plugins
```

Then run setup once and pick your models:

```text
/pstack:setup-pstack
```

> Third-party marketplaces have auto-update off. To update by hand: `claude plugin update pstack@cursor-plugins`.

> **Check:** type `/` in Claude Code. `prototype` and `pstack:*` commands (e.g. `/pstack:create-verification-skill`) are listed. Restart Claude Code if not.

## Steps

1. [Configure credentials](#configure-credentials)
2. [Upload KB files](#upload-kb-files-to-blob-storage)
3. [Start the pipeline](#start-the-pipeline)
4. [Next](#next)

---

## Configure Credentials

In `workshop1/sales-intelligence-jobs`:

1. Rename `local.settings.example.json` → `local.settings.json`.
2. Open the [workshop credentials doc](https://docs.google.com/document/d/1BhXjnNh3anZjxMOE_oWr5tojkQLm6X7w/edit?usp=sharing&ouid=115100016247713276633&rtpof=true&sd=true) and copy the values for **your group**:
   - `API_KEY`
   - `AZURE_STORAGE_CONNECTION_STRING`
   - `AzureWebJobsStorage`
   - `SQL_DB_SALESINTELLIGENCE`
   - `COSMOS_KEY`
3. Paste them into `local.settings.json`.
4. Set `AUDIENCE_NAME` to your name + group number, e.g. `yourname3`.

   > Case doesn't matter. The code lowercases it. Max 12 chars, letters/digits/hyphen only.

5. Set `COSMOS_ENDPOINT`:

   ```
   https://salesintelligence-agentic-ws-<YOURNUMBERASSIGNED>.documents.azure.com:443/
   ```

> **Check:** `AUDIENCE_NAME` is set and `COSMOS_ENDPOINT` is updated. Note both, plus `COSMOS_KEY`: Workshop 2 must use exactly the same three values.

---

## Upload KB Files to Blob Storage

From the repo root, this uploads local `knowledge-base/` to blob container `knowledge-base-<AUDIENCE_NAME>` (created if missing):

```bash
cd workshop1/sales-intelligence-jobs
npm install
npm run ingest:local
```

---

## Start the Pipeline

Once the files are copied, run in the same terminal. This chunks the KB so Cosmos DB has RAG-ready data for better search:

```bash
func start
```

> `address already in use` on port 7071? Another `func` is running. Stop it, or use `func start --port 7072`.

Wait for `"msg":"ingestion finished"` with `"ingested":124` and `"failed":0` (about 30 seconds), then stop it with Ctrl+C.

---

Once completed you will be able to see the output as below

![alt text](image-1.png)

## Next

Go to [Workshop 2](../workshop2/readme.md).
