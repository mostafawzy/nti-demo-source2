"""Convert the pinned embeddings archive plus the validated KV corpus to Vectorize NDJSON."""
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
    v = np.load(io.BytesIO(z.read("embeddings.npy")), allow_pickle=False)
docs = json.loads(corpus.read_text())
ids = {d["id"] for d in docs}
if len(rows) != 1123 or len(docs) < 1123 or len(ids) != len(docs) or v.shape != (1123, 1024) or v.dtype != np.float32:
    raise ValueError("Invalid corpus or vector shape")
if not np.isfinite(v).all() or not np.allclose(np.linalg.norm(v, axis=1), 1, atol=1e-5):
    raise ValueError("Non-finite or non-normalized embedding")
with output.open("w", encoding="utf-8") as f:
    for n, (r, d, value) in enumerate(zip(rows, docs[:1123], v, strict=True)):
        if r["row"] != n or d["id"] != r["point_id"] or d["chunk_id"] != r["chunk_id"]:
            raise ValueError(f"Row alignment mismatch: {n}")
        fields = {k: d[k] for k in ("initiative_id", "track_code") if d.get(k)}
        f.write(json.dumps({"id": d["id"], "values": value.tolist(), "metadata": fields},
                           separators=(",", ":"), allow_nan=False) + "\n")
print(f"Vectorize seed validated: {len(rows)} dense vectors, {len(docs) - len(rows)} sparse-only source chunks")
