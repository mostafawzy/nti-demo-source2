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
- [x] Re-run focused agentic tests after the final social fast-path and original-query-length fixes; all 31 agentic tests pass.
- [x] Re-run API-level agentic tests after the social fast-path fix; the worker request/response and greeting tests pass.
- [ ] Validate full API request/response, widget state compatibility, and deployed Preview flag behavior.

Exit gate: deterministic tests prove the model can retrieve, inspect observations, and retrieve again without route lock-in.

Implementation note (2026-12-15): the agentic API is wired behind NTI_AGENTIC_PREVIEW and does not replace the default runtime unless the Preview variable is explicitly enabled. The Worker bundle built successfully in the first CI run. The agentic-only suite initially had 20/21 passing; the remaining greeting-path failure was fixed by returning the social response directly without initializing the response assembler. The latest commit has not yet received a post-fix CI result. The first full-suite run reported six failures in pre-existing conversation, location, and reliability tests on the new-architecture base; these are being kept separate from agentic-specific failures. The first agentic API test also confirmed retrieval-before-planning and citation validation. Phase 1 remains open pending a clean post-fix test run and a deployed Preview verification.

## Phase 2 — Unified retrieval and domain tools
- [x] Make original-query hybrid retrieval available before agent planning for substantive questions.
- [x] Add broad retrieval as the recall floor; scoped retrieval is additive through the registry's recall-floor adapter.
- [x] Add explicit program, location, policy, procedure, and official-page tool contracts.
- [x] Normalize retrieved chunks and structured-tool evidence in a request-local evidence ledger.
- [x] Cross-check substantive tool results against an independent, unfiltered retrieval of the original user query.
- [x] Preserve independent original-query chunks in the evidence ledger even when the selected tool is wrong.
- [x] Keep broad comparison chunks unassigned; attach programme IDs only to programme-scoped evidence.
- [x] Apply the canonical `initiative_id` filter to programme-scoped vector retrieval; keep the original-query lane unfiltered.
- [x] Add a task/tool-family mismatch signal for model review when the selected tool conflicts with the original task.
- [x] Recover small, unambiguous Arabic location-name typos and prevent city-filtered requests from falling back to the full directory.
- [ ] Verify that cross-program policies and unscoped portal procedures survive entity-specific follow-up searches.

Exit gate: tool contract tests and retrieval tests prove no planner rewrite or entity filter can suppress original-query recall.

## Phase 3 — Evidence coverage and reconciliation
- [x] Add an advisory task/tool mismatch check using the original query family and selected tool family.
- [ ] Build requested-fact decomposition and evidence coverage matrix for compound questions.
- [ ] Re-query missing fact slots within budget.
- [x] Detect explicit metadata-keyed contradictions and preserve both source statements in the evidence ledger.
- [ ] Distinguish absent corpus evidence from retrieval misses and tool/provider failures.
- [ ] Add partial-answer policy with explicit missing fields.

Exit gate: compound golden cases show per-fact coverage; source conflicts are disclosed rather than silently resolved.

## Phase 4 — Grounded generation
- [ ] Generate only from normalized evidence and verified structured facts.
- [x] Require claim-to-evidence attribution and exact quote validation through the existing semantic answer validator.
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


Implementation note (2026-12-15, original-query reconciliation): substantive tool results now carry a second, unfiltered retrieval of the exact original question plus a comparison record (expected task, selected tool family, query coverage, and possible misroute). The evidence ledger ingests both tool evidence and independent chunks. Programme comparison retrieves one shared broad set plus separately scoped evidence per programme; broad chunks are no longer labelled as belonging to every compared programme. The location directory also recovers small, unique Arabic spelling variations and does not broaden a failed city-filtered search to all locations. Focused tests were added but have not yet been executed; no pass status is claimed.

Scoped comparison retrieval note (2026-12-15): the Cloudflare retriever now receives the programme's canonical `initiative_id` only on scoped paths. The broad/original-query path remains filter-free, so evidence attribution is based on the actual retrieval filter rather than a label added after an unscoped search.

CI verification note (2026-12-15): the Cloudflare Worker bundle build succeeded and the focused agentic suite passed 31/31, including wrong-tool/original-query reconciliation, evidence-ledger prioritization, programme-scoped comparison retrieval, and the worker API path. The full unit/regression suite still has two failures outside the agentic additions: `duplicate semantic actions are executed once` and `technical concepts use one planner response and no NTI retrieval`. The location-related regressions introduced during typo recovery have been corrected; the latest full run no longer reports location failures. The PR remains draft and the agentic route remains Preview-flagged.
