# NTI BGE-M3 embeddings — rebuilt

This export is being rebuilt **inside mostafawzy/nti-demo-source2 only**. The NTI team repository is read-only input; no files or branches in that repository are changed.

## Pinned source snapshot

- Source: https://github.com/Mosapmohamd/NTI-ChatBot
- Branch: `main`
- Commit: `d06a89ad9ea3ee30e43dc251453cf4134d1129a5`
- File: `data/chunked/chunks.jsonl` (blob `e29b4775340f06d5cc4421062c8c233f1c2d42cd`)
- Source records: 658
- Exported indexable chunks: **653**
- Unique chunk IDs: 653
- Dataset version: `1fb3ae58e5fee6deca988b15a219aa49acbd0d52ee5e803b7c1efc194185ebcb`

The six `rows/part-*.jsonl` files are a lossless sharding of the 653 indexable records. The Kaggle notebook merges them into `rows.jsonl` before embedding.

## Model settings

- Hugging Face model: `BAAI/bge-m3`
- Dense dimensions: 1,024
- Max sequence length: 1,024 (matches the retrieval implementation)
- Input: `embedding_text`
- Normalization: L2, enabled
- Output: float32 `embeddings.npy`

## Build using Kaggle (no local GPU needed)

1. Open `build_embeddings_kaggle.ipynb` in Kaggle.
2. Set Accelerator to **GPU T4** and turn **Internet** on.
3. Run all cells. The notebook loads the six pinned row shards from this branch, generates embeddings, validates alignment/dimensions/norms, writes the completed manifest and checksums, and packages the result as `NTI-BGE-M3-embeddings.zip`.
4. Download the ZIP from the Kaggle output. It contains `rows.jsonl`, `embeddings.npy`, `manifest.json`, `checksums.sha256`, `README.txt`, and `import_qdrant.py`.

## Qdrant import

Install dependencies:

```bash
pip install numpy "qdrant-client>=1.12"
```

Set `QDRANT_URL` and optionally `QDRANT_API_KEY`, then:

```bash
python import_qdrant.py --rows rows.jsonl --embeddings embeddings.npy --collection nti_chunks_bge_m3
```

A new collection is created by default. Existing collections are never deleted unless you explicitly pass `--recreate`. To move an alias after verifying the new collection, add `--alias nti_chunks`.

## Record types

```json
{
  "initiative": 53,
  "initiative_section": 31,
  "faq_pair": 93,
  "category": 97,
  "track": 375,
  "shared_module": 4
}
```
