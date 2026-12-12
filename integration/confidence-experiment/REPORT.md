# NTI live RRF and confidence investigation

2026-12-12. These are fresh repetitions of the three reported questions, not a recovery of their original request logs. The experiment used the same verified 1,123-chunk KV corpus, existing Vectorize index, BGE-M3 query embedding backend and Gemma 4 26B with the original Cloudflare generation settings (temperature 0, 420-token cap). The experimental worker emitted correlated structured console events and returned full diagnostics through the authenticated lab. The Cloudflare dashboard required sign-in, so its historical logs were not read. Pages normally exposes real-time tailing, not historical queryable logs. The baseline JavaScript adapter also mistakenly supplied an object rather than the generation trace callback; this affected observability, not the decision.

## Results

- **E00**, original hybrid and 0.35 generation gate: five chunks became zero for all three queries; zero Gemma calls. Exact reason: no_chunk_at_generation_threshold. RRF tops out at 2/61 = 0.0327868852 for two rankings, so 0.35 is mathematically unreachable.
- **E01**, dense-only with the original thresholds: all three reached Gemma and had source-marked replies. For DevOps, the reply emphasized DevSecOps rather than identifying the two direct DevOps tracks.
- **E02**, hybrid with no positive absolute cutoff on RRF: all three reached Gemma and had source-marked replies. The DevOps reply covered Cloud DevOps Accelerator and DevOps Engineer. The PCB response covered NTI services and ended mid-word in this run. This is not a claim that every answer or registration statement was independently verified.
- **E03**, separately calibrated dense confidence gate over hybrid-selected evidence: threshold 0.555088175. The 8-question development set (4 in-domain, 4 out-of-domain) fit 8/8. On the three held-out queries the gate let Data Engineer through and wrongly blocked DevOps and PCB despite relevant evidence. It is not a production threshold.
- **Python proof:** Original Python BM25, RRF and generator using the exact same live Vectorize candidate order as a fixture reproduced all 15 final chunk IDs, their order and scores, with zero numerical difference and zero LLM calls. This was a storage-seam replay, not a live Qdrant vs Vectorize evaluation.
- **Contact URL:** The Python generator emits the absolute official URL. The old Cloudflare response adapter calls sourceLink and replaces it with a relative mirror path for routes it finds in the local route map. This is separate from the gate. The experimental fix preserves the absolute URL and adds a clickable contact link separately from retrieved citations.

## Files

- [Full live traces](live-traces.json): unmodified and processed queries, expanded terms, filters, all dense/BM25/RRF rankings and scores, final selected chunks with full text, scores and counts entering and leaving generation, generated answers, sources, refusal reasons and correlation IDs.
- [Exact Vectorize fixture](vectorize-fixture.json) and [Python replay result](python-live-fixture-replay.json).

To reproduce the Python replay from the root with Python 3.12 and pydantic 2:

    python3 integration/confidence-experiment/oracle-replay.py --reference integration/team-baseline/reference --corpus integration/seed/corpus.json.gz --overlay src/chat/baseline/payload-metadata.mjs --dense-fixture integration/confidence-experiment/vectorize-fixture.json

The original temporary lab key was retired. A rerun deliberately requires a new high-entropy key and its SHA-256 in the preview-only NTI_EXPERIMENT_KEY_SHA256 variable. This does not affect the experimental chatbot route.

## Held-out question traces

### ايه التراكات المناسبة لحد عايز يشتغل Data Engineer؟

- Normalized: ايه التراكات المناسبة لحد عايز يشتغل Data Engineer؟
- Dense query: ايه التراكات المناسبة لحد عايز يشتغل Data Engineer؟
- BM25 query: ايه التراكات المناسبة لحد عايز يشتغل Data Engineer؟
- Expansion: []. Hard filters: none. Soft preferences: {'query_language': 'mixed'}.
- Correlation ID: 92b781fe-9629-4c74-bf67-ba7e55f43179

| Rank | Dense cosine | BM25 | Selected hybrid RRF |
|---:|---|---|---|
| 1 | DataOps Engineering (0.65143645) | DataOps Engineering (6.93435889) | DataOps Engineering (0.03278689) |
| 2 | Big Data Engineering (0.59943014) | Big Data Engineering (6.77591229) | NOC (Network Operations Center) Automation Engineer (0.02913851) |
| 3 | Software Testing Engineer (0.58281946) | Core Data Network Infrastructure (6.71243992) | Big Data Engineering (0.02894955) |
| 4 | DataOps Engineering (0.58261585) | NOC (Network Operations Center) Automation Engineer (6.67559157) | DataOps Engineering (0.02885015) |
| 5 | Enterprise Java Developer (0.58103126) | AIOps Engineer (6.25596142) | Big Data Analysis (0.02879039) |

| Run | Before → after gate | Gemma calls | Abstention reason | Generation ms |
|---|---|---:|---|---:|
| E00 | 5 → 0 | 0 | no_chunk_at_generation_threshold | 0 |
| E01 | 5 → 5 | 1 | none | 5687 |
| E02 | 5 → 5 | 1 | none | 5670 |
| E03 | 5 → 5 | 1 | none | 8260 |

### تراك devops

- Normalized: تراك devops
- Dense query: تراك devops
- BM25 query: تراك devops track course
- Expansion: ['track', 'course']. Hard filters: none. Soft preferences: {'query_language': 'mixed'}.
- Correlation ID: 907588ad-ba33-43e2-a564-3ccdbef2a571

| Rank | Dense cosine | BM25 | Selected hybrid RRF |
|---:|---|---|---|
| 1 | Professional DevSecOps Engineer (0.46629792) | DevOps Engineer (8.04372277) | Cloud DevOps Accelerator (0.03125763) |
| 2 | Professional DevSecOps Engineer (0.46438906) | DevOps Engineer (7.06524298) | DevOps Engineer (0.03062179) |
| 3 | Advanced VoIP and Collaboration Networks (0.46324152) | Cloud DevOps Accelerator (6.92751160) | Professional DevSecOps Engineer (0.02985740) |
| 4 | Professional DevSecOps Engineer (0.45143148) | Cloud DevOps Accelerator (6.90608563) | Cloud DevOps Accelerator (0.02895833) |
| 5 | Cloud DevOps Accelerator (0.44633242) | DevOps Engineer (6.90289352) | Professional DevSecOps Engineer (0.02878726) |

| Run | Before → after gate | Gemma calls | Abstention reason | Generation ms |
|---|---|---:|---|---:|
| E00 | 5 → 0 | 0 | no_chunk_at_generation_threshold | 0 |
| E01 | 5 → 5 | 1 | none | 9068 |
| E02 | 5 → 5 | 1 | none | 8012 |
| E03 | 5 → 0 | 0 | calibrated_dense_confidence_below_threshold | 0 |

### عمل دائرة pcb

- Normalized: عمل دائرة pcb
- Dense query: عمل دائرة pcb
- BM25 query: عمل دائرة pcb
- Expansion: []. Hard filters: none. Soft preferences: {'query_language': 'mixed'}.
- Correlation ID: 320e0831-37ca-4585-9f9d-0b955e168224

| Rank | Dense cosine | BM25 | Selected hybrid RRF |
|---:|---|---|---|
| 1 | NTI PCB Fabrication (0.53625727) | NTI PCB Fabrication (9.76772609) | NTI PCB Fabrication (0.03252247) |
| 2 | NTI PCB Fabrication (0.52338994) | NTI PCB Fabrication (9.40283819) | NTI PCB Fabrication (0.03252247) |
| 3 | NTI PCB Fabrication (0.51447020) | NTI PCB Fabrication (9.08938037) | NTI Scientific Departments (0.03033088) |
| 4 | NTI Scientific Departments (0.48714608) | NTI Scientific Labs (8.11730878) | NTI Scientific Labs (0.03030999) |
| 5 | Analog IC Design (0.47294432) | NTI Scientific Labs (7.89949805) | NTI Scientific Labs (0.03011775) |

| Run | Before → after gate | Gemma calls | Abstention reason | Generation ms |
|---|---|---:|---|---:|
| E00 | 5 → 0 | 0 | no_chunk_at_generation_threshold | 0 |
| E01 | 5 → 5 | 1 | none | 9440 |
| E02 | 5 → 5 | 1 | none | 8085 |
| E03 | 5 → 0 | 0 | calibrated_dense_confidence_below_threshold | 0 |
