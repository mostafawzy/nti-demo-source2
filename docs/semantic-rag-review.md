# Ask NTI — semantic RAG review

Base: `b82a152bc757e449c5d311ea10d345f461cd8bf7` (Cloudflare team preview). This review branch does not deploy. The legacy route is still the default. The new route requires the existing preview host guard, `TEAM_RAG_MODE=cloud-native`, and `NTI_ORCHESTRATION=semantic-v1`. The production worker path is unchanged. Do not enable the flag on a shared preview before review and native-provider evaluation. Roll back by unsetting the flag.

## Audit

| Area | Baseline finding |
| --- | --- |
| `navigation.mjs` and related modules | Regex routing, fixed HireReady flows and prewritten outcomes could intercept a question before Gemma saw it. ‘المنح المخصصة للطلبة’ became a keyword search and failed. A mixed eligibility/account question answered only the first intent. |
| `catalog-search.mjs` / `catalog.mjs` | Mixed catalog data access, alias matching, lexical detection and response presentation. Retain deterministic catalog-tree navigation and exact canonical IDs. |
| Catalog | Structured program/category/track IDs, names, source URLs and a closed flag. A false/missing flag is **not** evidence of an open registration. Prior eligibility data included broad, inherited study-year values; the individual popup may specify narrower conditions. |
| Chunks and retrieval | The mirror uses `src/chuncks.jsonl` (filename as in the repo), primarily for the separate production lexical path. The tested preview uses the upstream 1,128-row chunk release: 1,123 are indexable, loaded through private KV and BGE-M3/Vectorize. Cloud RAG adds BM25, RRF, filtering and a scoped FAQ preference. Its source-ID check did not guarantee facts; the sampled ETA reply reversed a published numerical bound. Do not include the private corpus or embeddings in this patch. |
| Conversation state | `sessionStorage` kept the UI transcript and selected catalog node locally. API requests exposed the selection but not previous utterances. |
| Frontend | JSON/SSE response contract: `answer`, `sources`, `choices`, `selection`, `trackList`, `refused`. Exact popup anchors matter; account links must be trusted. No style/layout change. |

## Incremental migration

1. The opt-in semantic route uses the existing Gemma deployment, no new dependency. It asks the model for up to five read-only calls and validates tool names, argument schema, entity IDs and approved URLs. It accepts both Workers AI and OpenAI-style native return shapes. If native output is absent/rejected, it tries validated JSON; if that fails, it only tries read-only knowledge retrieval. Native function calling is documented by Cloudflare, but no live candidate inference was run in review.
2. Verified catalog entities back the directory. The server validates the active selection and uses at most three short prior user turns, with email and long-number redaction on both ends. It does not infer account data from chat. Structured UI buttons bypass semantic intent because the UI already expresses the operation; typed questions go through the planner. Controls keep the existing DOM and response contract.
3. `knowledge_retrieval`, `catalog_search`, `track_details`, `eligibility`, `registration_status`, `portal_links`, `catalog_browse` return facts and evidence; `clarify` and `out_of_scope` are bounded controls. Compound requests execute independent calls in parallel. The model receives evidence IDs, not authority to mint user-facing URLs. For a known program, retrieval uses its validated scope. Non-track text still uses the existing multilingual BM25 expansion; that is retrieval preprocessing, not the new intent classifier.
4. `program-sources.json` and `semantic/portals.json` centralize reviewed routes from the existing site map. `scripts/build-track-requirements.py` generates program restrictions and track excerpts from mirrored official pages. Program-wide restrictions and track-specific details remain separate. Verified user-supplied study year/graduation information supports criterion checks, not admission decisions. An empty registration observation registry means no *live* assertion is currently made. A confirmed observation requires a matching official source, timestamp, and a short explicit validity window. Closed snapshot flags can be displayed as snapshot evidence. There is no status crawler or automatic feed in this increment.
5. Gemma composes the answer. Each factual point needs a validated source ID and exact quote substring. The checker rejects new digits, certain explicit minimum/maximum reversals, and model-generated links. It is not an entailment verifier. Typed registration facts are rendered deterministically. A factual declaration, URL, or untrusted argument cannot trigger a write or protected-account action. All tools are read-only. Selectors, account access, source privacy and production behavior are intentionally not delegated to the model.
6. Keep legacy files until candidate parity is demonstrated. On this branch they are a rollout comparison/rollback path, not the semantic request router. The centralized source registry is used by the new route; removing duplicated legacy route configuration is a later cleanup gated on parity. Review workflow runs tests and bundles only. It has no deployment job and requires no deployment secrets.

## Evaluation and acceptance gate

- Run `python3 scripts/build-track-requirements.py && node --test tests/*.test.mjs`. Local patch tests used materialized sources for 6 program pages and 11 track popups; GitHub review CI builds the full repository. Existing 54 tests plus 18 new tests passed locally (72 total). New tests cover the real student-discovery wording, dialect and English, comparisons, year scope, follow-up history, explicit navigation, model response framing, unsupported queries, adversarial URL/number/status cases, usage instrumentation, and scope-preserving retrieval. Test LLM responses are controlled fixtures.
- Fourteen paired-baseline inputs were sent to the existing public preview before changing local sources. They included 6 anonymized paraphrases of public user discussions and 8 deliberately authored regression cases. All returned HTTP 200; that is not accuracy. Two observed defects were the ETA lower-bound mistake and incomplete coverage of the eligibility-plus-account question. User follow-ups supplied additional review cases. Public discussion text is for evaluation only, never knowledge evidence or a prompt template.
- Run `python3 evals/compare-previews.py --before https://BASE/api/ask --after https://CANDIDATE/api/ask --out paired.json` only after a reviewed candidate preview exists. This runner captures answer, sources, total request latency and testable expected URL paths. Human-rubric grading for each supported intent uses official sources, and labels justified abstention separately. A URL path hit is not citation correctness or faithfulness. Use controlled/privileged harness instrumentation for actual planner choices, retrieval ranks and provider usage; the public endpoint intentionally exposes none of those. `orchestrate` keeps timings, tool names and provider-supplied usage in memory in an injected metrics object; null means not reported.
- Actual candidate LLM tool accuracy, correctness, faithfulness, real retrieval metrics, latency and tokens cannot be compared with the live baseline before an opt-in deployment or a matching authenticated Worker harness. Local contract tests do not replace a paired live evaluation. The feature remains off by default. No design changes, push to the live branch, or production deployment are part of this review.

## Vendor documentation

- https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/
- https://developers.cloudflare.com/workers-ai/features/function-calling/traditional/

### Baseline observations

| Measurement | Deployed legacy preview | Candidate review branch |
| --- | --- | --- |
| Full HTTP smoke sample | 14/14 received HTTP 200; median 3,933 ms, exploratory p95 13,122 ms, one run per query (includes network). | Not measured against a live candidate. |
| Robustness / contracts | 54 local legacy tests passed. | 72 local tests passed. Mocked native tools and structured fallback covered; mixed intent and student-audience discovery passed with verified sources. |
| Answer quality / faithfulness | Two manually identified errors: ETA lower-bound reversal and incomplete combined eligibility/portal reply. This is not a general accuracy estimate. | Quote, number and example bound-polarity guards passed in fixtures. No live semantic score. |
| Retrieval quality | Public API doesn't expose candidate ranks; no corpus-wide live recall measure. | Underlying prior hybrid retriever reused, scoped-evidence fixture passed. No measured live ranking change. |
| Tool and citation quality | Tool accuracy not observable on legacy public API. URLs available for inspection, not proof of entailment. | Plan validation, two-scope comparisons and per-claim quote checks passed with controlled model responses. No real LLM tool accuracy measured. |
| Tokens | Public baseline API does not expose provider usage. | Optional metrics receiver records provider usage only when returned (instrumentation verified with a fixture); no real candidate token comparison. |

### Compatibility: ambiguous track registration

A typed registration question with an identical title in multiple programs does not answer for an arbitrary match. Resolver-provided alternative IDs render as one-off program-labelled clarification buttons. Clicking one chooses the verified track and resumes its registration check on the same question. Explicit program names or relevant selected-track context avoid the redundant clarification. This is not the same as the three track navigation buttons, which remain restricted to a browsing flow.
