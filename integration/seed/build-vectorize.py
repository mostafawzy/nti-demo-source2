"""Build dense vectors for the pinned corpus and newly extracted location chunks."""
import hashlib, io, json, sys, zipfile
from pathlib import Path
import numpy as np

archive, corpus, output = map(Path, sys.argv[1:])
with zipfile.ZipFile(archive) as z:
    for line in z.read("checksums.sha256").decode().splitlines():
        expected, name = line.split()
        if hashlib.sha256(z.read(name)).hexdigest() != expected:
            raise ValueError(f"Checksum mismatch for {name}")
    rows = [json.loads(s) for s in z.read("rows.jsonl").splitlines()]
    base_vectors = np.load(io.BytesIO(z.read("embeddings.npy")), allow_pickle=False)

docs = json.loads(corpus.read_text())
ids = {d["id"] for d in docs}
if len(rows) != 1123 or len(docs) < 1123 or len(ids) != len(docs):
    raise ValueError("Invalid corpus row count or duplicate IDs")
if base_vectors.shape != (1123, 1024) or base_vectors.dtype != np.float32:
    raise ValueError("Invalid pinned embedding shape or dtype")
if not np.isfinite(base_vectors).all() or not np.allclose(np.linalg.norm(base_vectors, axis=1), 1, atol=1e-5):
    raise ValueError("Non-finite or non-normalized pinned embedding")

for n, (row, doc) in enumerate(zip(rows, docs[:1123], strict=True)):
    if row["row"] != n or doc["id"] != row["point_id"] or doc["chunk_id"] != row["chunk_id"]:
        raise ValueError(f"Row alignment mismatch: {n}")

extra_docs = docs[1123:]
if extra_docs:
    if any(d.get("record_type") != "location" or d.get("section_type") != "address"
           or d.get("metadata", {}).get("location_evidence") is not True
           or not d.get("url", "").endswith("/contact_us.html") for d in extra_docs):
        raise ValueError("Only source-validated Contact Us address chunks may be appended")
    # Generate only the additional vectors with the same multilingual BGE-M3
    # family used by the retrieval service; the pinned 1,123 vectors stay intact.
    import torch
    from FlagEmbedding import BGEM3FlagModel
    model = BGEM3FlagModel("BAAI/bge-m3", use_fp16=torch.cuda.is_available())
    encoded = model.encode([d["title"] + "\n" + d["text"] for d in extra_docs],
                           batch_size=4, max_length=512)
    extra_vectors = np.asarray(encoded["dense_vecs"], dtype=np.float32)
    if extra_vectors.shape != (len(extra_docs), 1024) or not np.isfinite(extra_vectors).all():
        raise ValueError("Invalid generated BGE-M3 location embeddings")
    norms = np.linalg.norm(extra_vectors, axis=1, keepdims=True)
    if np.any(norms == 0):
        raise ValueError("Zero-norm location embedding")
    extra_vectors = extra_vectors / norms
    vectors = np.concatenate([base_vectors, extra_vectors], axis=0)
else:
    vectors = base_vectors

with output.open("w", encoding="utf-8") as f:
    for doc, value in zip(docs, vectors, strict=True):
        metadata = {k: doc[k] for k in ("initiative_id", "track_code") if doc.get(k)}
        if doc.get("metadata", {}).get("location_evidence") is True:
            metadata["location_evidence"] = True
        f.write(json.dumps({"id": doc["id"], "values": value.tolist(), "metadata": metadata},
                           separators=(",", ":"), allow_nan=False) + "\n")
print(f"Vectorize seed validated: {len(vectors)} vectors, 1024 dimensions")
