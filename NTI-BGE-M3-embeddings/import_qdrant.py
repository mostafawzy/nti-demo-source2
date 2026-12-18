#!/usr/bin/env python3
"""Safely import the NTI BGE-M3 export into a new Qdrant collection."""
from __future__ import annotations
import argparse, hashlib, json, os, uuid
from pathlib import Path
import numpy as np
from qdrant_client import QdrantClient, models

DIM = 1024
NAMESPACE = uuid.UUID("6f1c2f0e-4b7e-4c52-9a53-6e7d1d0c0a11")
PAYLOAD_FIELDS = ("chunk_id","record_id","doc_id","parent_id","initiative_id","initiative",
"category_id","category","category_type","track_id","track_name","track_code","record_type",
"section_type","title","heading_path","source_url","source_page_url","page_url","initiative_url",
"category_url","recommendation_url","apply_url","registration_status","language","scraped_at",
"content_hash","section_hash","chunk_index","chunk_count","previous_chunk_id","next_chunk_id",
"dataset_version","metadata","token_count","word_count")

def load_rows(path):
    rows=[json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x.strip()]
    if len({r.get("chunk_id") for r in rows}) != len(rows): raise ValueError("Duplicate chunk_id")
    if any(not r.get("chunk_id") or not r.get("text") or not r.get("embedding_text") for r in rows):
        raise ValueError("Missing required chunk fields")
    if any(r.get("indexable",True) is False for r in rows): raise ValueError("Non-indexable row in export")
    return rows

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--rows",type=Path,default=Path("rows.jsonl"))
    ap.add_argument("--embeddings",type=Path,default=Path("embeddings.npy"))
    ap.add_argument("--collection",default="nti_chunks_bge_m3")
    ap.add_argument("--alias")
    ap.add_argument("--batch-size",type=int,default=64)
    ap.add_argument("--recreate",action="store_true")
    a=ap.parse_args()
    url=os.environ.get("QDRANT_URL")
    if not url: ap.error("Set QDRANT_URL")
    rows=load_rows(a.rows)
    vec=np.load(a.embeddings,mmap_mode="r",allow_pickle=False)
    if vec.shape != (len(rows),DIM): raise ValueError(f"Expected {(len(rows),DIM)}, got {vec.shape}")
    sample=np.asarray(vec[::max(1,len(vec)//32)],dtype=np.float32)
    if not np.isfinite(sample).all() or not np.allclose(np.linalg.norm(sample,axis=1),1,atol=2e-3):
        raise ValueError("Sample vectors are invalid or not L2-normalized")
    client=QdrantClient(url=url,api_key=os.environ.get("QDRANT_API_KEY"))
    if client.collection_exists(a.collection):
        if not a.recreate: raise SystemExit(f"{a.collection} exists; choose another collection or use --recreate")
        client.delete_collection(a.collection)
    client.create_collection(collection_name=a.collection,
        vectors_config=models.VectorParams(size=DIM,distance=models.Distance.COSINE),
        hnsw_config=models.HnswConfigDiff(m=16,ef_construct=128))
    for field in ("language","record_type","section_type","initiative_id","doc_id","category_id","track_code","category_type","registration_status"):
        client.create_payload_index(a.collection,field,models.PayloadSchemaType.KEYWORD)
    for start in range(0,len(rows),a.batch_size):
        points=[]
        for i in range(start,min(start+a.batch_size,len(rows))):
            r=rows[i]
            payload={k:r.get(k) for k in PAYLOAD_FIELDS if k in r}
            payload["text"]=r["text"]
            payload["url"]=r.get("recommendation_url") or r.get("source_page_url") or r.get("source_url")
            payload["kind"]="faq" if r.get("record_type") in ("faq","faq_pair") else "page"
            raw="|".join(("BAAI/bge-m3",r.get("content_hash",""),r.get("section_hash",""),hashlib.sha256(r["embedding_text"].encode()).hexdigest()))
            payload["fingerprint"]=hashlib.sha256(raw.encode()).hexdigest()[:24]
            points.append(models.PointStruct(id=str(uuid.uuid5(NAMESPACE,r["chunk_id"])),
                vector=np.asarray(vec[i],dtype=np.float32).tolist(),payload=payload))
        client.upsert(a.collection,points=points,wait=True)
        print(f"Imported {min(start+a.batch_size,len(rows))}/{len(rows)}")
    count=client.count(a.collection,exact=True).count
    if count!=len(rows): raise RuntimeError(f"Point count mismatch: {count} != {len(rows)}")
    if a.alias:
        ops=[]
        for x in client.get_aliases().aliases:
            if x.alias_name==a.alias: ops.append(models.DeleteAliasOperation(delete_alias=models.DeleteAlias(alias_name=a.alias)))
        ops.append(models.CreateAliasOperation(create_alias=models.CreateAlias(collection_name=a.collection,alias_name=a.alias)))
        client.update_collection_aliases(change_aliases_operations=ops)
    print(json.dumps({"collection":a.collection,"points":count,"alias":a.alias},indent=2))
if __name__=="__main__": main()
