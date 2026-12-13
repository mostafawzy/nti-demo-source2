# Team RAG seed

These files live outside the Pages output directory. Do not copy the seed directory into `dist` or publish it.

- `corpus.json.gz` contains the pinned 1,123 source chunks and their KV retrieval payloads.
- `NTI-BGE-M3-embeddings.zip` contains the original 1,123 float32 BGE-M3 embeddings (1,024 dimensions).
- Branch addresses are extracted from the built Contact Us page into additional source-linked chunks. The page text and URL are the source of truth; no hand-maintained location answer file is used.
- The added address chunks are appended to the KV corpus and embedded with BGE-M3 during the seed build. The original 1,123 dense vectors remain unchanged and aligned with the pinned embedding archive.

## Rebuild the corpus

1. Decompress the existing KV corpus:
   ```bash
   gzip -dc integration/seed/corpus.json.gz > /tmp/nti-corpus-base.json
   ```
2. After the site files are available, extract the branch addresses from the exact Contact Us page snapshot:
   ```bash
   python3 scripts/build-contact-chunks.py dist/contact_us.html /tmp/nti-location-chunks.jsonl
   ```
3. Append those chunks using the same tokenizer as the Worker:
   ```bash
   node integration/seed/append-location-chunks.mjs /tmp/nti-corpus-base.json /tmp/nti-location-chunks.jsonl /tmp/nti-corpus.json
   ```
   The builder validates the NTI source URL, chunk IDs and source text. Each branch remains a separate chunk with its original source URL.
4. Build the dense Vectorize payload. The original 1,123 vectors are reused; only the newly extracted address chunks require BGE-M3 inference. Run this in Colab or another environment with enough memory, after installing `FlagEmbedding` and PyTorch:
   ```bash
   pip install FlagEmbedding
   python3 integration/seed/build-vectorize.py integration/seed/NTI-BGE-M3-embeddings.zip /tmp/nti-corpus.json /tmp/nti-vectors.ndjson
   ```
5. Verify the corpus checksum and seed only the dedicated replacement account. The command below validates only; add `--apply` when intentionally publishing:
   ```bash
   sha256sum /tmp/nti-corpus.json
   python3 integration/seed/seed-cloudflare.py /tmp/nti-corpus.json /tmp/nti-vectors.ndjson --expected-sha256 <SHA256_FROM_PREVIOUS_COMMAND>
   ```
   The seed script checks the target account, namespace, index dimensions, existing vector count, and every KV/vector ID pair before writing. If the existing index has 1,123 vectors, it appends only the new location vectors; it does not replace the original vectors.
6. Keep the existing `AI` binding and `TEAM_RAG_MODE=cloud-native`, `NTI_ORCHESTRATION=semantic-v1`, `NTI_TEAM_RAG_MAIN=enabled`, and verified `NTI_TEAM_RAG_MAIN_HOST` settings.
7. Verify New Capital, Qena and Menoufia address questions. Answers must quote the retrieved chunk and cite `contact_us.html`. An unindexed or unverified branch must return insufficient evidence rather than a guessed address.

Do not change the original Pages project, tokens, bindings, account, or namespaces during this rebuild. `location_evidence` is a retrieval hint only; it is never used as the address itself.
