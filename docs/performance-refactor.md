# Ask NTI performance branch

The comparison base is b895ac5, the host-only follow-up to 36203aa. The active entry point is src/worker.mjs on the performance preview host. The previous host configuration and application UI remain unchanged. The changes require no corpus migration.

## Request flow

1. Validate host, method, origin and body. Read bounded state and handle controls, greetings and verified catalog or popup facts locally.
2. Resolve program and track names once for the final question. A bare comparison with verified programs skips the planner. Otherwise the planner may return distinct actions, entity kinds, a conversational response or a general educational explanation. Institutional requests must use scoped tools. User-provided history is untrusted and cannot establish institutional facts.
3. Share embeddings and identical searches within a request. Preserve BGE-M3, BM25, RRF, KV and Vectorize. Each comparison scope retrieves independently. A failed scope leaves other results usable. Service page rankings are keyed by the payload array for the loaded corpus. No answer or question cache persists across users.
4. Pack relevant passages by scope. Use one composition and validation path for both initial generation and repair. Check served IDs, original quotes, links, language, protected facts, numbers and codes. Send unresolved paraphrases to semantic verification. Only validated claims may appear in a response. Keep total duration, weekly hours and format separate.
5. Prefer grounded partial results. Only a single comparison can issue a scoped repair within the existing nine-second elapsed-time gate. Invalid compositions can use published metadata. The worker withholds truncated output. There is no raw token streaming because the evidence check requires complete claims.
6. Return safe sources and redacted state. A confirmed topic change drops previous turns. The client keeps its existing controls and history protocol.

## Conversation state and trace contract

The API now emits State v2 while continuing to accept legacy v1 sessions:

- `active` contains only explicitly active program and track IDs.
- `result_set` stores the operation, validated audience/funding filters, program scope, bounded topic, dataset version and count. The client does not need a duplicated array of every catalog track ID.
- `pending_state` stores the pending operation, missing fields and only the currently offered choices.
- `turns` are bounded and sanitized. Client-supplied profile fields are ignored; applicant context is reconstructed from user turns.
- Temporary v1 aliases are retained only where the current worker still needs them. Old sessions are normalized on input.

Request logs include request ID, pipeline/model version, stage timings, operation and evidence IDs, state version/size/count metadata, provider usage when available, and the generated Contact Us dataset version. They deliberately exclude raw questions, full conversation turns and profile values. Retrieval diagnostics record bounded candidate/chunk identifiers and scores, not the original query text.

The generated location dataset version is read from the artifact produced during the build, rather than copied into source code. This makes the trace identify the exact generated location inventory used by that deployment.

## Configuration changes

| Setting | Before | Current |
|---|---|---|
| Planner tokens | 340 | 384–768 |
| Composer tokens | 512–2,048 | Evidence-dependent, ceiling 4,096 |
| Repair tokens | 230 | Same formula applied to missing rows |
| Verification tokens | 75 or 65 | 48 plus 6 per unresolved claim |
| Claims | Four, each at most 320 characters | No fixed count. Long non-extracts require review |
| Candidate bytes per scope | 9,800 | 7,600–14,200 |
| Per-source text bytes | 1,550 | 1,500–3,000 |
| Candidate sources | 10 then 5 or 6 | 5–11, bounded by existing retrieval depth |
| Packed card budget | 4,100 estimated bytes | 3,200–7,100 estimated bytes |
| Conversation | 3 turns with 170/135 characters | Up to 8 turns within a 2 KB serialized history budget, prioritizing current input and latest applicant constraint |
| Worker orchestration | 590 lines | 524 lines |

The limits above are safety budgets. The available evidence, response language and provider behavior determine actual usage. The complete pipeline has more code for validation, budgeting and observability. The worker now shares routing, retrieval and composition paths. No files were removed.

## Offline measurements

Node 24.24.0, 10 warmups and 100 measured requests per case per revision. Each run used the same tests/offline-performance.mjs harness. Timings in milliseconds measure the in-process request handler through JSON decoding. Providers and search are deterministic fixtures. Bytes are the sum of serialized model messages and exclude transport headers and schemas.

| Fixture | Calls before → after | Searches | Prompt bytes | p50 ms | p95 ms |
|---|---|---|---|---|---|
| Greeting | 0 → 0 | 0 → 0 | 0 → 0 | 0.066 → 0.039 | 0.181 → 0.097 |
| Complete catalog | 0 → 0 | 0 → 0 | 0 → 0 | 1.454 → 0.460 | 1.746 → 0.680 |
| Explicit comparison | 2 → 1 | 2 → 2 | 5596 → 1615 | 2.284 → 1.335 | 3.312 → 1.785 |
| Duplicate planned action | 3 → 2 | 2 → 1 | 6486 → 5729 | 2.424 → 0.930 | 2.723 → 1.192 |

The duplicate fixture deliberately repeats the same query. Independent subquestions still need separate work. Results vary by machine and run. The harness asserts both expected facts and both source links for the last two cases. Other tests check complete catalog sets, unrelated requests, partial answers, invented references, altered numbers, truncation and failed retrieval. The original 91 historical cases had 86 passes and five deferred advisor cases. Across all Node suites 407 passed, five skipped and zero failed. The separate legacy replay passed 15 of 15. Fourteen legacy fixture failures reproduced before edits. Updates supply the missing DOM text-node mock, use the baseline adapter's actual host, exercise the model instead of a direct catalog result, and assert the structured contact source.

## Reproduction

Run from the repository root with Node, Python, the Python reference dependencies and esbuild available.

```sh
set -eu
python3 scripts/build-track-requirements.py
npx --yes esbuild@0.28.2 src/worker.mjs --bundle --format=esm --loader:.jsonl=text --outfile=dist/_worker.js
export NTI_SEED_CORPUS="$(mktemp)"
trap 'rm -f "$NTI_SEED_CORPUS"' EXIT
gzip -dc integration/seed/corpus.json.gz > "$NTI_SEED_CORPUS"
node --test tests/baseline/*.test.mjs tests/*.test.mjs tests/historical-regression.mjs
node tests/legacy-regression-replay.mjs
node tests/offline-performance.mjs
```

The build indexed 140 of 140 tracks, 134 published requirement or audience sections and seven program audience rules. The local ESM bundle was 1,302,958 bytes. Generated files are excluded from these commits.

## Provider limits and interpretation

Cloudflare's [Gemma model reference](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) documents response_format and max_completion_tokens. Its [JSON mode guide](https://developers.cloudflare.com/workers-ai/features/json-mode/) describes schema requests and possible provider failures. The default keeps JSON object mode. NTI_STRICT_CLAIMS=enabled opts into a per-composition schema whose source enum contains only the served IDs. That setting has only been exercised with a mocked binding. Local checks apply in both modes.

The trace records requested ceilings, message bytes, provider-reported usage where available and stage timings. Server-Timing separates request parsing, retriever initialization, planning, retrieval, composition, verification and local checks. A model-stage duration includes binding and provider wait. Browser network time, provider compute, actual token usage and live response quality were not measured. Live quality evaluation would require authorized paired requests and human assessment of completeness, relevance and source entailment. Lexical and semantic filters remain fallible. General explanations are model knowledge and carry no NTI citations.
