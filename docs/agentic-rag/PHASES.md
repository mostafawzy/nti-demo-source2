# Agentic RAG Implementation Phases

Branch: `feat/agentic-rag-pipeline`

## Phase 0 — Baseline and reproducibility
- [ ] Pin baseline commit and deployment build.
- [ ] Make the 30-case Instinct suite reproducible against the same build and request payloads.
- [ ] Restore Preview trace read access (token + KV permissions) and verify writes and reads independently.
- [ ] Capture planner input/output, tool decisions, original and rewritten retrieval queries, candidates, selected evidence, generation response, validation reason, and final disposition.
- [ ] Separate provider errors, malformed model output, schema failures, evidence-ID failures, unsupported claims, and deadline failures.

Exit gate: every regression case can be mapped to the exact failing stage, or explicitly classified as missing corpus/source data.

## Phase 1 — Agent runtime and tool contracts
- [x] Add the bounded iterative execution loop with step, call, observation, and deadline budgets.
- [x] Support parallel independent calls and additional calls after observing results.
- [x] Add request-local observations, duplicate-call suppression, and failure isolation.
- [x] Add a typed, allow-listed registry with argument validation and adapters for catalog, track details, eligibility, registration observations, portal links, locations, and knowledge/website/policy/procedure retrieval.
- [x] Wire registry allow-list and schema validation into the bounded agent loop.
- [x] Add a Cloudflare AI native-tool decision adapter and a research runner with mandatory original-query retrieval, bounded iterative tool use, and evidence aggregation.
- [x] Create the registry from request-scoped production runtime dependencies (retriever, source resolver, request context, and deadline).
- [x] Wire the research runner and evidence-validated composer behind the NTI_AGENTIC_PREVIEW Preview-only /api/ask flag.
- [x] Execute focused unit tests for repeated retrieval, parallel calls, invalid tools/arguments, duplicate calls, max-step exhaustion, timeout, and tool failure isolation.
- [x] Add API-level tests for original-query retrieval, evidence-validated answers, widget response contract, and greeting bypass.
- [ ] Validate full API request/response, widget state compatibility, and deployed Preview flag behavior.

Exit gate: deterministic tests prove the model can retrieve, inspect observations, and retrieve again without route lock-in.

Implementation note (2026-12-15): the typed registry, adapter tests, and loop-level registry enforcement are committed. Cloudflare successfully built the branch Preview at `b7980c6` before the latest loop integration commit; a fresh build is still pending. This validates only the Worker bundle build, not the test suite. The regression workflow now runs for this feature branch and pull requests targeting `new-architecture`. The first full run exposed six baseline failures outside the agentic-only suite; those are being tracked separately. Phase 1 remains open until request-scoped runtime dependencies are wired and the tests are executed.

## Phase 2 — Unified retrieval and domain tools
- [ ] Make original-query hybrid retrieval available for every substantive NTI question.
- [ ] Add broad retrieval as the recall floor; scoped retrieval is additive.
- [ ] Add explicit program, location, policy, procedure, and official-page tool contracts.
- [ ] Normalize structured tool outputs and retrieved chunks into a common evidence format.
- [ ] Preserve cross-program policies and unscoped portal procedures during entity-specific requests.

Exit gate: tool contract tests and retrieval tests prove no planner rewrite or entity filter can suppress original-query recall.

## Phase 3 — Evidence coverage and reconciliation
- [ ] Build requested-fact decomposition and evidence coverage matrix for compound questions.
- [ ] Re-query missing fact slots within budget.
- [ ] Detect contradictory values and preserve both source statements.
- [ ] Distinguish absent corpus evidence from retrieval misses and tool/provider failures.
- [ ] Add partial-answer policy with explicit missing fields.

Exit gate: compound golden cases show per-fact coverage; source conflicts are disclosed rather than silently resolved.

## Phase 4 — Grounded generation
- [ ] Generate only from normalized evidence and verified structured facts.
- [ ] Require claim-to-evidence attribution and exact quote validation.
- [ ] Validate numbers, dates, minimum/maximum wording, eligibility, registration freshness, language, and links.
- [ ] Preserve valid claims if another independent claim is invalid, while clearly disclosing omissions.
- [ ] Add unsupported and clarification behavior only after retrieval opportunities are exhausted.

Exit gate: zero fabricated factual claims in adversarial and golden tests; supported partial answers remain useful.

## Phase 5 — Performance and multi-user readiness
- [ ] Parallelize independent tools and retrieval branches.
- [ ] Cache immutable catalog and corpus indexes; isolate user state.
- [ ] Add per-stage deadlines, cancellation, bounded concurrency, and backpressure.
- [ ] Benchmark p50/p95 latency, tokens, retrieval calls, and tool calls under concurrent load.
- [ ] Compare quality/latency against the current baseline.

Exit gate: quality improves without violating agreed latency and concurrency budgets.

## Phase 6 — Preview integration and release
- [ ] Integrate behind a preview-only feature flag and separate pipeline version.
- [ ] Replay the existing golden suite plus new Arabic, Egyptian Arabic, English, code-switching, multi-intent, and follow-up cases.
- [ ] Run Cloudflare Preview smoke tests and verify deployed commit/build identity.
- [ ] Document rollback to the current pipeline.
- [ ] Production promotion requires explicit approval.

## Working rules
- No question-specific hardcoding as a substitute for shared architecture.
- No production/default-branch edits.
- No deployment claim without checking the exact deployed commit.
- Every phase ends with tests and an evidence-based report before proceeding to the next risky integration step.
