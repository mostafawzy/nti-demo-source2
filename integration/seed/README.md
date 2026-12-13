# Team RAG seed

These files live outside the Pages output directory. Do not copy them into `dist` or publish the seed directory.

- `corpus.json.gz`: the pinned 1,123 source chunks and their KV retrieval payloads.
- `NTI-BGE-M3-embeddings.zip`: the original 1,123 float32 BGE-M3 embeddings (1,024 dimensions).
- Branch addresses are now extracted from the built Contact Us page as additional source-linked chunks. Their text and URL come from the page; no second hand-maintained address directory is used.
- The added address chunks are included in the KV sparse corpus. The original 1,123 dense vectors remain aligned with the pinned embedding archive, so no model inference is required for those existing vectors.

## Rebuild

1. Unzip/decompress the original chunks, row map and embedding archive into a temporary private directory outside `dist`.
2. After the site files are available, extract branch addresses from the exact page snapshot:
   ```bash
   python3 scripts/build-contact-chunks.py dist/contact_us.html /tmp/nti-location-chunks.jsonl
   ```
3. Rebuild the KV corpus, passing the generated location chunks as the optional fifth argument:
   ```bash
   node integration/seed/build-kv-corpus.mjs /tmp/chunks.jsonl /tmp/rows.jsonl /tmp/manifest.json /tmp/nti-corpus.json /tmp/nti-location-chunks.jsonl
   ```
   The builder validates the original 1,123 chunk/embedding mappings and appends only source-validated Contact Us chunks. The original chunk text, IDs and URLs are retained.
4. Build the dense Vectorize payload. The script writes the original 1,123 vectors; the additional address chunks are intentionally sparse-only KV records:
   ```bash
   python3 integration/seed/build-vectorize.py /tmp/NTI-BGE-M3-embeddings.zip /tmp/nti-corpus.json /tmp/nti-vectors.ndjson
   ```
5. Verify the corpus checksum and seed only the dedicated replacement account:
   ```bash
   sha256sum /tmp/nti-corpus.json
   python3 integration/seed/seed-cloudflare.py /tmp/nti-corpus.json /tmp/nti-vectors.ndjson --expected-sha256 <SHA256_FROM_PREVIOUS_COMMAND>
   ```
   Add `--apply` only when intentionally publishing. The script still checks the target account, namespace, index dimensions and vector count before writing.
6. Add the `AI` binding and use the existing `TEAM_RAG_MODE=cloud-native`, `NTI_ORCHESTRATION=semantic-v1`, `NTI_TEAM_RAG_MAIN=enabled`, and verified `NTI_TEAM_RAG_MAIN_HOST` settings.
7. Verify New Capital, Qena and Menoufia address questions. Each answer must cite the Contact Us page; an unindexed or unverified branch must return insufficient evidence rather than a guessed address.

Do not change the original Pages project, tokens, bindings, account, or namespaces during this rebuild. The source page and chunk are the only authority for an address; `location_evidence` is a retrieval hint, not an answer field.
