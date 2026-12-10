# Retrieval eval dataset

`eval/queries.json`: 200 silver-labelled queries over the KB chunks (Cosmos `type='chunk'`).

Regenerate: `npm run build:rerank-dataset` (app dir; needs Cosmos/SQL/OpenAI env) - runs `eval/dataset.ts` then `eval/qa-dataset.ts`. Seed 42; LLM, embedding, SQL and vector results are cached in `eval/.cache/` (git-ignored) so reruns are near-free. Delete the cache to resample/regenerate.

## Method
1. Read all chunks, skip <150 chars, sample ~214 sources spread across the 5 categories and docs.
2. SQL context (read-only SELECTs on customers/opportunities/reps by code) feeds the generator.
3. gpt-4o-mini writes one question per source chunk; type assigned deterministically.
4. Labels: source chunk = 3; candidates = top-30 vector (query embedding) + chunks of the same doc / sharing linked ids; gpt-4o-mini grades 0-3 in batches of 8; only grades >=1 kept. `expectedDocIds` = docs with grade >=2.

## Distribution
- Type: paraphrase 68, policy 63, customer 29, id_exact 20, multi_hop 20.
- Category: Customer Intelligence 65, Product Knowledge 43, Market Intelligence 32, Sales Operations 30, Sales Playbooks 30.
- 116 of 124 docs covered. Labels/query: median 12 (1-34). Grades: 696 x3, 755 x2, 1058 x1.

## Caveats
- KB is small: only 234 chunks (124 docs); 200 queries use ~85% of them, so sources are near-exhaustive and one chunk = one query.
- Only 54 chunks carry customer/opportunity ids, which caps id_exact/multi_hop variety. id_exact queries are often "deal value/stage of OPP-xxxx" (answerable from SQL too).
- Labels are silver (LLM judge, not human). Judge only sees vector top-30 + linked chunks; relevant chunks outside that pool are unlabeled (treated as 0), so recall is optimistic for vector-like retrievers.
- Few queries are vague without context (e.g. Q001 "the report", Q084, Q191 lack an entity). Review/prune if strictness matters.
- Cosmos embeddings are the same model used by the app, which biases candidate pools toward vector search.

## QA set (`eval/qa.json`, LLM answer quality)
44 items, interleaved so `--limit N` samples every category: 20 SQL (expected answers from read-only SELECTs at build time, so they track the live DB), 20 KB (policy/paraphrase/customer queries from `queries.json`; reference answer + required facts written by the chat model from the grade-3 chunks), 4 SQL+KB (multi_hop queries + SQL facts of linked codes). Fields: `question, expectedAnswer, requiredFacts[], expectedRoute, expectedFormat, relevantKeys[]` (grade>=2 chunk keys).

## Running
`npm run test:rerank -- [--limit N] [--repeats N] [--skip-llm]` writes `eval/rerank/reports/<timestamp>/` (summary.json, results.json, rag.csv, llm.csv, report.md); `/evals` in the app lists every run. LLM items run the real agent and are judged by the chat deployment (temp 0); pass = mean(correctness, faithfulness, format) >= 0.6. Agent token cost is not exposed by `runAgent`, so only judge cost is reported.
