# Baseline evaluation, 2026-12-12

Deployed baseline code: c8fab93e92f2437034ad798eb722fdf7bcd838f1.
Production and the comparison branch were not changed. The [baseline preview](https://team-rag-baseline.nti-demo-source2.pages.dev/?ask=open) loaded and accepted typed questions. The read-only readiness endpoint reported ready=true, 1,123 vectors, and the baseline pipeline header. That check validates bindings are present, index count and the stored corpus hash, not embedding equivalence.

## Executed tests

- 87 query comparisons using pinned Python normalization, language/dialect detection, expansion, metadata filtering and optional context processing.
- 21 retrieval comparisons using the original Python as oracle with deterministic mock provider data and tolerance 1e-12.
- 19 generation tests (16 pinned Python oracle comparisons and three wrapper tests).
- Two Cloudflare adapter tests, including one using the real pinned KV corpus with a mock embedding response.
- All 129 passed on Node 24.24.0 and Python 3.12.16 with pydantic 2.13.4. No model calls were made during these automated tests. Cloudflare-compatible esbuild bundling also passed.
- Offline endpoint run: all 28 requested/extra cases returned HTTP 200 and all 28 abstained, with 26 non-empty evidence lists under a **simulated dense outage**. There were zero real embedding/generation calls. See evaluation-offline.json for selected IDs, fusion scores, actual replies, and local timings. These figures are not deployed-system performance or correctness estimates.

## Live comparison

Both prompts were submitted through the widget on each actual preview. The same two prompts were previously sent from the shell, where all four direct API requests received Cloudflare HTTP 403 / Error 1010 (browser signature denied) without a pipeline header; those timings are failure timings, not API latency. See evaluation-live.json for the direct failures. Do not retry with a changed signature or network path. The browser observations below are from the separately requested interactive widget tests.

| Prompt | Team baseline | rag-improvements |
| --- | --- | --- |
| I017 | Refused: "I could not find this in NTI's official sources. Please use Contact Us: /contact_us.html" | Refused: "I couldn’t verify the answer from the available evidence." Contact NTI link. |
| تراكات الـ AI | Refused in Arabic; no retrieved citations shown. | Returned 15 visible track links across five programs, including distinct Machine Learning entries for Upskilling and Summer Training. Does not claim applications are open. |

On the baseline, default hybrid cannot reach the generator threshold (RRF k=60, at most 2/61 versus 0.35). This is a tested upstream behavior, not evidence the retrieved chunks were wrong. No model answer quality can be assessed if that gate blocks generation.

Not measured: live same-vector Qdrant/Vectorize comparison, full live evaluation set, Hit@5/10, Recall@K, MRR/nDCG, groundedness, citation and URL accuracy rates, refusal accuracy or production latency percentiles. These require matched live retrieval diagnostics and a labeled evaluation set (plus more than two observed live questions), and are not inferred from the oracle suite. Voice controls and widget markup were present; microphone capture and full choice-navigation behavior were not verified. Uploaded documentation and tests only, without overwriting shared KV or Vectorize.
