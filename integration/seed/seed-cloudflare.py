"""Publish prepared RAG seeds to the approved replacement Cloudflare account only."""
import argparse
import hashlib
import json
import os
import re
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

TARGET_ACCOUNT = "da50e0d8bcf7665ed41e230819a500a9"
INDEX = "nti-demo-source2-1123"
NAMESPACE_TITLE = "nti-demo-source2-corpus"

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("corpus", type=Path)
    ap.add_argument("vectors", type=Path)
    ap.add_argument("--apply", action="store_true", help="Write only to the replacement account")
    args = ap.parse_args()
    corpus = args.corpus.read_bytes()
    rows = json.loads(corpus)
    vectors = args.vectors.read_bytes().splitlines(keepends=True)
    kv_ids = [r["id"] for r in rows]
    if len(rows) != 1123 or len(set(kv_ids)) != 1123 or len(vectors) != 1123:
        raise ValueError("Expected 1,123 distinct matched chunks")
    for row, line in zip(rows, vectors, strict=True):
        vector = json.loads(line)
        if row["id"] != vector["id"] or len(vector["values"]) != 1024:
            raise ValueError("KV/Vectorize ID mismatch or invalid dimension")
    print("Seed pair verified: 1,123 matched corpus rows and vectors.")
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
    if len(matches) != 1 or not re.fullmatch("[0-9a-f]{32}", matches[0]["id"]):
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
    for key in ("initiative_id", "track_code"):
        indexes_for_key = [m for m in metadata if m.get("propertyName") == key]
        if not indexes_for_key:
            cf(path + "/metadata_index/create", "POST", {"propertyName": key, "indexType": "string"})
        elif indexes_for_key[0].get("indexType") != "string":
            raise RuntimeError(f"Unexpected metadata index type: {key}")
    def count_vectors():
        return cf(path + "/info").get("vectorCount")

    count = count_vectors()
    if count == len(vectors):
        print("Vectorize already contains all 1,123 vectors; skipped re-upload.")
    elif index_created:
        for start in range(0, len(vectors), 250):
            cf(path + "/upsert?unparsable-behavior=error", "POST", b"".join(vectors[start:start + 250]), "application/x-ndjson")
    else:
        print(f"Waiting on the existing Vectorize index (last count: {count!r}); not re-uploading.")
    for _ in range(18):
        count = count_vectors()
        if count == len(vectors):
            break
        time.sleep(5)
    else:
        raise RuntimeError(f"Expected 1,123 vectors, observed {count!r}; KV was not changed")
    cf(kv_path, "PUT", corpus, "application/octet-stream")
    if hashlib.sha256(cf(kv_path, raw=True)).digest() != hashlib.sha256(corpus).digest():
        raise RuntimeError("Remote KV checksum mismatch")
    print("Cloudflare confirmed the 1,123 vectors and the exact corpus checksum.")

if __name__ == "__main__":
    main()

