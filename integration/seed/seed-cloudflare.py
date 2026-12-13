"""Publish prepared RAG seeds to the approved replacement Cloudflare account only."""
import argparse
import hashlib
import json
import os
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

TARGET_ACCOUNT = "da50e0d8bcf7665ed41e230819a500a9"
INDEX = "nti-demo-source2-1123"
NAMESPACE_TITLE = "nti-demo-source2-corpus"
NAMESPACE_ID = "cf14efdcb6014e53ba58891d0844d7f8"

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("corpus", type=Path)
    ap.add_argument("vectors", type=Path)
    ap.add_argument("--apply", action="store_true", help="Write only to the replacement account")
    ap.add_argument("--expected-sha256", required=True, help="SHA-256 of the exact prepared corpus JSON")
    args = ap.parse_args()
    corpus = args.corpus.read_bytes()
    if hashlib.sha256(corpus).hexdigest() != args.expected_sha256:
        raise ValueError("Unexpected replacement corpus checksum")
    rows = json.loads(corpus)
    vectors = args.vectors.read_bytes().splitlines(keepends=True)
    kv_ids = [r["id"] for r in rows]
    if len(rows) < 1123 or len(set(kv_ids)) != len(rows) or len(vectors) != len(rows):
        raise ValueError("Expected one vector for every unique KV chunk")
    for row, line in zip(rows, vectors, strict=True):
        vector = json.loads(line)
        if row["id"] != vector["id"] or len(vector["values"]) != 1024:
            raise ValueError("KV/Vectorize ID mismatch or invalid dimension")
    print(f"Seed pair verified: {len(rows)} KV chunks and {len(vectors)} aligned dense vectors.")
    if not args.apply:
        return

    if os.environ.get("CLOUDFLARE_ACCOUNT_ID") != TARGET_ACCOUNT:
        raise RuntimeError("Refusing to write outside the replacement account")
    token = os.environ["CLOUDFLARE_API_TOKEN"]
    base = "https://api.cloudflare.com/client/v4/accounts/" + TARGET_ACCOUNT
    def cf(path, method="GET", data=None, ctype="application/json", raw=False):
        if isinstance(data, dict):
            data = json.dumps(data, allow_nan=False).encode()
        headers = {"Authorization": "Bearer " + token, "Content-Type": ctype}
        try:
            with urlopen(Request(base + path, headers=headers, method=method, data=data), timeout=45) as response:
                result = response.read()
        except HTTPError as error:
            raise RuntimeError(f"Cloudflare rejected {method} {path}: HTTP {error.code}") from None
        if raw:
            return result
        result = json.loads(result)
        if not result.get("success"):
            raise RuntimeError(f"Cloudflare did not confirm {method} {path}")
        return result["result"]

    namespaces = cf("/storage/kv/namespaces?per_page=100")
    matches = [ns for ns in namespaces if ns["title"] == NAMESPACE_TITLE]
    if len(matches) != 1 or matches[0]["id"] != NAMESPACE_ID:
        raise RuntimeError("Expected the dedicated namespace created in the new account")
    kv_path = "/storage/kv/namespaces/" + matches[0]["id"] + "/values/nti-main-v1%3Acorpus"
    vectorize = "/vectorize/v2/indexes"
    listed = cf(vectorize)
    indexes = listed if isinstance(listed, list) else listed["indexes"]
    index = next((i for i in indexes if i["name"] == INDEX), None)
    index_created = index is None
    if index_created:
        index = cf(vectorize, "POST", {"name": INDEX, "config": {"dimensions": 1024, "metric": "cosine"}})
    if not all(index["config"].get(k) == v for k, v in {"dimensions": 1024, "metric": "cosine"}.items()):
        raise RuntimeError("Unexpected Vectorize index configuration")
    path = vectorize + "/" + INDEX
    metadata = cf(path + "/metadata_index/list")
    if isinstance(metadata, dict):
        metadata = metadata.get("metadataIndexes") or metadata.get("indexes") or []
    verify_filters = []
    for key in ("initiative_id", "track_code"):
        indexes_for_key = [m for m in metadata if m.get("propertyName") == key]
        if not indexes_for_key:
            cf(path + "/metadata_index/create", "POST", {"propertyName": key, "indexType": "string"})
        elif len(indexes_for_key) != 1:
            raise RuntimeError(f"Ambiguous metadata indexes for {key}")
        elif indexes_for_key[0].get("indexType") != "string":
            declared = indexes_for_key[0].get("indexType")
            if declared in ("number", "boolean"):
                raise RuntimeError(f"Unexpected metadata index type for {key}: {declared}")
            print(f"Cloudflare did not report a recognized type for {key}; checking actual string filter behavior.")
            verify_filters.append(key)
    def count_vectors():
        return cf(path + "/info").get("vectorCount")

    count = count_vectors()
    if count == len(vectors):
        print(f"Vectorize already contains all {len(vectors)} vectors; skipped re-upload.")
    elif index_created:
        upload = vectors
    elif count == 1123 and len(vectors) > 1123:
        # Preserve the pinned base vectors and append only newly embedded location chunks.
        upload = vectors[1123:]
    else:
        raise RuntimeError(f"Unexpected existing Vectorize count {count!r}; expected 1,123 base vectors or {len(vectors)} total vectors")
    if count != len(vectors):
        for start in range(0, len(upload), 250):
            cf(path + "/upsert?unparsable-behavior=error", "POST", b"".join(upload[start:start + 250]), "application/x-ndjson")
    for _ in range(18):
        count = count_vectors()
        if count == len(vectors):
            break
        time.sleep(5)
    else:
        raise RuntimeError(f"Expected {len(vectors)} vectors, observed {count!r}; KV was not changed")
    for key in verify_filters:
        candidates = (json.loads(line) for line in vectors)
        sample = next((entry for entry in candidates if isinstance(entry.get("metadata", {}).get(key), str) and entry["metadata"][key]), None)
        if sample is None:
            raise RuntimeError(f"No verified local string sample for {key}")
        options = {"vector": sample["values"], "topK": 5, "returnMetadata": "all"}
        expected = sample["metadata"][key]
        positive = cf(path + "/query", "POST", {**options, "filter": {key: {"$eq": expected}}})["matches"]
        negative = cf(path + "/query", "POST", {**options, "filter": {key: {"$eq": "nti-seed-sanity-absent-value-9d20"}}})["matches"]
        if (not any(hit.get("id") == sample["id"] for hit in positive)
                or any(hit.get("metadata", {}).get(key) != expected for hit in positive)
                or negative):
            raise RuntimeError(f"Existing Vectorize string filter did not pass positive/negative checks: {key}; KV was not changed")
        print(f"Verified the existing {key} string filter with a stored embedding (no model inference).")
    cf(kv_path, "PUT", corpus, "application/octet-stream")
    if hashlib.sha256(cf(kv_path, raw=True)).digest() != hashlib.sha256(corpus).digest():
        raise RuntimeError("Remote KV checksum mismatch")
    print(f"Cloudflare confirmed {len(rows)} KV chunks, {len(vectors)} vectors and the exact corpus checksum.")

if __name__ == "__main__":
    main()

