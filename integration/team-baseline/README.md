# Team RAG baseline

Only the team-rag-baseline preview serves this implementation. Other branches
remain independent. The Python source of truth is pinned in manifest.json.
This is an infrastructure port, not the semantic orchestrator, catalog intent
router, or the old lexical answering path.

JS stages: QueryProcessor → Workers AI embedding → Vectorize dense candidates
and BM25 rebuilt from the original payload → RRF → diversity selection →
original generation threshold → bilingual source-numbered prompt → citation gate.
The widget receives the old answer/source shape plus the original ChatResponse fields;
it does not receive retrieval traces. An exact response header identifies the pipeline.
The adapter reads the existing KV/index and never writes them. The payload
overlay supplies missing fields from the pinned Python ingestion projection and
restores its URL precedence. The overlay is compressed (gzip plus base64) in
the worker; the stored KV corpus is hash-checked before use.

## Reproduce
From the root, decompress the existing seed to a local file with
`gzip -dc integration/seed/corpus.json.gz > /tmp/nti-seed-corpus.json`.
Use Node 24 and Python 3.12 with pydantic 2.13.4; then run
`NTI_SEED_CORPUS=/tmp/nti-seed-corpus.json node --test tests/baseline/*.test.mjs`.
The Python oracles use the unmodified pinned reference copies, apart from test
injections for providers. Retrieval numeric comparisons use absolute 1e-12.
The test startup checks out one reference revision; no model runs in the suite.

## Known limits
- With two lists and RRF k=60, the greatest reachable fused score is 2/61
  (~0.03279). The original generator requires score >=0.35, and upstream
  RetrievalHit.to_contract forwards the fused score, not dense cosine. A
  default hybrid result therefore always abstains before generation. This
  is intentionally preserved and covered against Python.
- Workers AI BGE-M3 is not verified to return the same vector as the upstream
  FlagEmbedding runtime. Vectorize is not Qdrant. Only initiative_id and
  track_code are indexed in the existing Vectorize resource; other filters
  post-filter up to 100 provider results. That can miss eligible matches.
- Default generation backends differ (Cloudflare Gemma vs Ollama Qwen3).
  Since generation is gated in hybrid mode, answer quality of these models
  has not been compared.
- Original citation URLs can be program/category pages without a specific
  track anchor. Local route adaptation keeps any anchor that exists; it
  does not invent a missing anchor or turn a retrieved category into a track.
- QueryProcessor supports contextual rewriting like upstream, but the pinned
  RagPipeline does not pass conversation history to retrieval. The widget's
  visible history and voice controls are unchanged. Structured catalog browse
  actions from the old orchestrator are not reproduced by this baseline.
- Internal structured logs omit raw queries, user-provided eligibility values,
  source text and provider error bodies. They record candidate IDs and scores,
  mode and stage timings, score gate, and available model usage.
- The branch hostname is exact, not a wildcard. Production keeps its own
  worker and pipeline. The baseline preview is for testing, not promotion.

## Future experiments (not implemented)
Calibrate score thresholds per retrieval mode, compare both embedding
implementations with equal stored vectors, index all required metadata fields
on a separate test index, and evaluate grounded citations after enabling generation.
