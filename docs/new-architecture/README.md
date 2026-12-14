# Ask NTI — Evidence-first architecture

## Phase 1 — audit findings

The current pipeline is a hybrid of deterministic early exits, intent planning, tool-specific retrieval, evidence packing, and claim validation. It has useful safeguards, but the order of operations makes retrieval quality dependent on an early tool/target decision.

### Confirmed design risks

1. **Tool selection precedes most retrieval.** `compilePlan` resolves a tool and entity scope before `requestRetrieval` is called. An incorrect planner action can therefore choose the wrong retrieval path.
2. **Retrieval applies entity filters before candidate selection.** `contextualFilters` creates initiative/track filters for single targets. This can hide relevant chunks when entity resolution is incomplete or the question compares several programmes.
3. **Retrieval and evidence selection are tool-shaped.** Different tools use different top-K values and packing policies. The tool decision therefore influences which evidence is even available to generation.
4. **Several deterministic fast paths bypass the RAG path.** Contact facts, location directories, program/track catalogues, duration facts, and some application flows can return before general evidence retrieval. These are valid only when their structured source is authoritative and the question matches that source's scope.
5. **Comparison is not a first-class task end-to-end.** Comparison packing has special logic, but a planner can still choose a general knowledge/catalogue tool and fail to construct a balanced evidence set for every named entity.
6. **Conversation recovery is late.** Some social/ordinary statements are only classified after retrieval returns no evidence. Noise hits can suppress conversational handling and produce an irrelevant insufficient-evidence response.
7. **Trace visibility is uneven.** Retrieval diagnostics exist, but there is no stable golden-case ID join and no built-in chunk-recall report against expected supporting chunks.

### Required architecture invariants

- Retrieval candidate generation must not depend on a single early entity decision.
- Broad candidate retrieval and scoped retrieval are complementary; scoped retrieval must not erase broad candidates.
- Entity and task resolution happen after candidate evidence is visible, with explicit evidence coverage.
- Every factual claim must cite evidence that was actually passed to generation.
- Comparison must preserve entity boundaries and represent missing dimensions as unknown.
- Social conversation must not be routed through evidence sufficiency checks.
- Abstention, clarification, partial answer, and answer are separate expected outcomes.
- Evaluation must measure supporting-chunk recall, evidence coverage, answerability behavior, groundedness, and latency separately.

## Phase 2 — retrieval core

The request retriever now performs an unfiltered broad candidate pass first, then an additional scoped recall pass when an entity target exists. Both result sets are deduplicated and combined before target-aware evidence selection. The broad pass has a larger candidate budget; the scoped pass is additive, not authoritative.

A lightweight post-fusion reranker orders candidates using query-term coverage, exact phrase match, available dense/sparse ranks and scores, and entity scope. This is a transparent reranking stage, not a cross-encoder. Trace diagnostics record candidate counts and top rerank scores.

## Phase 3 — evidence-aware task resolution

Clear declarative social statements are classified before retrieval, while NTI, catalogue, learning, and factual questions remain on the knowledge path. This prevents incidental vector hits from converting ordinary conversation into an evidence-sufficiency failure.

After retrieval, the worker resolves the response task using the user route, selected tool, target entities, retrieved hits, and selected evidence. It records evidence coverage and missing target IDs. Multi-entity comparisons are routed to the evidence-matrix packing strategy only when the request actually names multiple targets.

## Phase 4 — response strategies

Response strategies are separated into conversation, catalogue discovery, comparison matrix, policy-grounded eligibility, location, service, curriculum, and source-grounded QA. They reuse existing validators and source policy; this phase does not relax claim validation or invent unsupported fields.

## Phase 5 — golden evaluation

The JSONL evaluator validates dataset structure and duplicate IDs, joins traces by `eval_id` or normalized question, and computes supporting-chunk Recall@K plus missing chunk IDs. Pass `eval_id` in an Ask NTI request to correlate its persisted trace:

```json
{"question":"...","eval_id":"NTI_EVAL_0001"}
```

Run locally:

```bash
node scripts/evaluate-golden-dataset.mjs ./nti_golden_eval_dataset.jsonl ./traces.jsonl
```

The evaluator does not treat a fluent answer as proof of retrieval success. The dataset's expected behavior and chunk references remain the source of truth.

## Rollout constraints

- This branch is isolated from the current deployment branch.
- No Cloudflare deployment is performed by this implementation.
- The supplied golden JSONL remains an external evaluation input; do not replace or rewrite its expected answers while evaluating.
- The reranker is a transparent lexical/rank reranker. A learned cross-encoder should be considered only after offline Recall@K and latency measurements justify it.
