# Team RAG seed
These files live outside the Pages output directory. Do not copy them into `dist` or publish this directory.
- `corpus.json.gz`: 1,123 KV rows, reconstructed from the pinned team corpus using the row map in the embeddings archive and the same tokenizer as the Worker.
- `NTI-BGE-M3-embeddings.zip`: 1,123 original float32 BGE-M3 embeddings, 1,024 dimensions, with IDs and checksums. No new model inference needed for document vectors.
- This is a validated reconstruction, not an export of the old account's KV namespace. Cloudflare retrieval parity needs a separate live test.

Use the target account only. Do not change the original Pages project, tokens or bindings.
1. Unzip/decompress into a temporary private directory outside `dist`; use `build-vectorize.py ZIP CORPUS_JSON OUTPUT_NDJSON` (requires NumPy).
2. Create a new KV namespace (`NTI_CORPUS`) with key `nti-main-v1:corpus` and upload the plain corpus JSON. Never attach data to a publicly served directory.
3. Create a dedicated cosine index, 1024 dimensions (`NTI_INDEX`); define string metadata indexes `initiative_id` and `track_code` before upserting the generated NDJSON. Verify the count is 1,123.
4. Add the `AI` binding. Set `TEAM_RAG_MODE=cloud-native`, `NTI_ORCHESTRATION=semantic-v1`, `NTI_TEAM_RAG_MAIN=enabled`, and `NTI_TEAM_RAG_MAIN_HOST` to the verified new Pages hostname.
5. For the Git-connected Pages build use `python3 scripts/build-track-requirements.py && npx --yes esbuild@0.28.2 src/worker.mjs --bundle --format=esm --loader:.jsonl=text --outfile=dist/_worker.js`, with output `dist`.
6. Verify the new homepage, Summer Training, track popups, `/preview-status`, a grounded PCB response, and a live semantic comparison before any cutover.
