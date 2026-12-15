# NTI Assistant — Agentic RAG Architecture

## Status
Architecture and migration contract for `feat/agentic-rag-pipeline`. The agentic API is wired behind `NTI_AGENTIC_PREVIEW`; the default/production runtime has not been switched.

## Objective
Replace brittle, one-shot intent routing with a bounded retrieval-augmented agent. The model proposes task interpretation and tool selection. Deterministic tools own NTI facts. Independent retrieval and evidence gates constrain planner mistakes; an evidence layer owns provenance, conflict handling, and claim verification.

## Non-negotiable invariants
1. Every substantive NTI factual request must have a knowledge-retrieval path available, regardless of the first planner label.
2. Structured tools (catalog, locations, eligibility, policies, procedures, portals) complement retrieval; they do not suppress it.
3. The agent may make additional tool calls after inspecting earlier results.
4. No NTI-specific factual claim is generated without source-backed evidence or a verified structured fact.
5. Greetings and clearly unrelated requests do not trigger unnecessary retrieval.
6. Missing, conflicting, stale, or incomplete evidence must be represented explicitly, never silently guessed.
7. Tool calls are read-only, schema-validated, allow-listed, bounded by step/call/deadline budgets, and isolated per request.
8. Production/default branch and production routing remain unchanged during migration.
9. Planner decisions are proposals, not evidence: `out_of_scope`, general-explanation, and clarification decisions cannot suppress relevant original-query evidence.

## Target request lifecycle

`request → context normalization → agent loop ⇄ tool registry → evidence ledger → coverage/conflict validation → grounded response → trace`

### Agent loop
At each iteration the model receives:
- current user request and relevant conversation context;
- available tool schemas;
- previous tool observations in compact form;
- outstanding information requirements;
- remaining step/time budget.

It can request one or more independent tools, ask one necessary clarification, or submit a final-answer proposal. A final proposal is not accepted until evidence validation succeeds.

### Tool families
- `search_knowledge`: hybrid lexical + dense retrieval, broad by default; scoped retrieval is additive.
- `search_catalog` / `get_program_details` / `compare_programs`: canonical program and track records.
- `search_locations` / `get_location_details`: branch, address, contact, and facility records.
- `search_policies`: cross-entity policies such as one-time application restrictions.
- `search_procedures`: account creation, sign-in, application, and document-upload steps.
- `search_website`: official page discovery and canonical links.
- `get_registration_observations`: time-bounded observations only; catalog snapshots are not live status.
- `general_help` and `out_of_scope`: non-NTI conversation handling.

Existing tools may initially back multiple families, but their contracts must remain explicit and independently testable.

## Planner authority and failure containment
The planner is not the single point of truth. The original-query retrieval happens before the first decision. A tool-family mismatch or explicit location-scope mismatch causes tool-specific evidence to be withheld from generation; independent original-query evidence remains available. The executor applies a planner scope hint only when the user's original wording does not express a more specific category. An early `out_of_scope`, `general_explanation`, or `clarify` decision is not allowed to suppress relevant retrieved evidence.

For location questions, `search_locations` accepts `nti_premises`, `creativa_hub`, or `all_locations`. The explicit original query wins over the hint. Greater Cairo aliases include the three NTI premises at Nasr City, Smart Village, and New Capital; their structured city identities remain Cairo, Giza, and New Capital respectively.

For declaration/pledge downloads, the response layer extracts direct PDF links from retrieved official NTI evidence, including PDF source URLs. If the source/index does not contain an exact official PDF URL, the system must not invent one.

## Site-wide conversational scope policy
The site injects the same assistant widget across its HTML pages and routes its requests through the shared `/api/ask` endpoint. The scope contract is therefore applied in both the Agentic preview path and the existing reliability path, rather than being implemented as page-specific answers.

- NTI institutional facts must be source-grounded; missing NTI evidence is distinct from an unrelated request.
- Unrelated everyday requests receive a brief role boundary and specialist-source direction; the assistant does not answer them.
- Greetings and clear social messages stay conversational. Misspelled/fragmentary messages are interpreted only when their meaning is clear; otherwise ask one clarification.
- General explanations are allowed only for technical/learning concepts materially related to NTI training, with an explicit scope declaration.
- Empty-evidence decisions are independently adjudicated after the planner, so the planner's proposed disposition is not the sole authority.
- Parent programme mentions resolve at programme level. Course/track intent returns the complete child-track set; a bare programme name does not select an arbitrary child track. Course-intent matching tolerates a one-character spelling variation in generic intent terms.

## Retrieval policy
For substantive NTI requests, broad retrieval on the original user wording is the recall floor. Query rewrites, entity-scoped searches, catalog lookups, and policy/procedure searches are additional retrieval paths. A planner rewrite must never replace the original query. Independent searches should execute concurrently, deduplicate by stable chunk ID, and preserve source metadata. Task-family or explicit location-scope mismatches mark the corresponding tool evidence as suspect; suspect tool-specific evidence is excluded from the ledger while the independent original-query lane is retained. Official PDF URLs are surfaced only when the exact link appears in retrieved NTI evidence; URLs are never constructed.

## Evidence ledger
Each observation is normalized into:
- source ID, title, canonical URL, source type, retrieval timestamp;
- entity scope and fact type (entity-scoped, cross-entity policy, portal procedure, institutional fact, location, programme/track detail);
- exact text or structured fact;
- retrieval path and score/rank;
- conflict group, if the same fact has competing published values.

The ledger is request-local. It must not leak between users or sessions.

## Coverage and conflict validation
Before generation, decompose compound requests into requested fact slots. Mark each slot as supported, partially supported, conflicting, missing, or not applicable. Search again for missing slots while budget remains. If two official sources disagree, report both values with source context and do not choose one without a defensible freshness/authority rule.

## Grounded generation
The response composer receives only the user request, relevant conversation context, covered fact slots, and evidence ledger. Each factual claim must cite one or more exact evidence spans or verified structured facts. Numbers, dates, bounds, eligibility, and status require strict validation. Partial answers must clearly label what remains unverified.

## Performance and reliability
- Parallelize independent tool calls.
- Cache immutable catalog/index data and safe retrieval results; never cache personal/session state globally.
- Apply per-tool timeouts and a global request deadline.
- Bound agent iterations and total tool calls.
- Record stage latency, model/token usage, tool arguments after redaction, retrieval candidates, evidence IDs, coverage, conflicts, and validation failures.
- Keep tracing failure separate from request execution failure.

## Migration
The current reliability pipeline remains the baseline. The agentic pipeline is introduced behind a preview-only feature flag, compared against the existing golden dataset, and promoted only after quality, latency, and safety gates pass. No production flag or default branch is changed as part of this branch bootstrap.
