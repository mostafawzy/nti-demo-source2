#!/usr/bin/env python3
"""Replay the pinned NTI Python E00 at its storage seam, without calling a model.

Defaults: compare exact corpus BM25 with an empty dense list and with one
deliberately idealized rank-1 dense hit per query. A dense fixture replaces both
scenarios with the supplied ranked candidates. Neither is a live Qdrant run.
"""
import argparse
import base64
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sys

HERE = Path(__file__).resolve().parent
UPSTREAM = "d2661174aae33b69f7e31c3f49dce9eae77b238b"
CORPUS_SHA = "c8d5c1929eccfeea3a3d7e7ea41de7f07c0bb8962cd078fb482e8e8544139a10"
OVERLAY_SHA = "b5fecc079cb63120c6a4d18e3135cfa05fa78b97c086bd4c536c8f64ccd7c37a"
QUERIES = [
    "ايه التراكات المناسبة لحد عايز يشتغل Data Engineer؟",
    "تراك devops",
    "عمل دائرة pcb",
]
CONFIG_KEYS = (
    "MIN_SCORE", "ALLOWED_SOURCE_DOMAIN", "CONTACT_URL", "RETRIEVAL_MODE",
    "RETRIEVAL_TOP_K", "DENSE_TOP_K", "SPARSE_TOP_K", "RRF_K",
    "DENSE_MIN_SCORE", "SPARSE_MIN_SCORE", "HYBRID_MIN_SCORE", "BM25_K1",
    "BM25_B", "MAX_CHUNKS_PER_RECORD", "ENABLE_QUERY_EXPANSION",
    "ENABLE_QUERY_REWRITING", "ENABLE_AUTO_FILTERS", "ENABLE_ADJACENT_EXPANSION",
)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def load_payloads(corpus_path, overlay_path, fields, point_id):
    raw = corpus_path.read_bytes()
    if corpus_path.suffix == ".gz":
        raw = gzip.decompress(raw)
    overlay_raw = overlay_path.read_bytes()
    if sha256(raw) != CORPUS_SHA or sha256(overlay_raw) != OVERLAY_SHA:
        raise ValueError("Inputs are not the pinned deployment corpus/overlay")
    packed = re.search(rb'export default "([A-Za-z0-9+/=]+)"\s*;', overlay_raw)
    if not packed:
        raise ValueError("Unexpected payload overlay format")
    overlay = json.loads(gzip.decompress(base64.b64decode(packed.group(1), validate=True)))
    records = json.loads(raw)
    by_id = {}
    by_chunk = {}
    for row in records:
        chunk_id, uuid = row["chunk_id"], row["id"]
        if uuid in by_id or chunk_id in by_chunk or uuid != point_id(chunk_id):
            raise ValueError("Corpus contains a duplicate or non-upstream UUID")
        enriched = {**row, **overlay[chunk_id]}
        payload = {k: enriched.get(k) for k in fields}
        payload["text"] = row["text"]
        payload["kind"] = "faq" if payload["record_type"] in ("faq", "faq_pair") else "page"
        payload["url"] = payload["recommendation_url"] or payload["source_page_url"] or payload["source_url"]
        by_id[uuid] = by_chunk[chunk_id] = payload
    if len(by_id) != len(overlay) or len(by_id) != 1123:
        raise ValueError("Expected exactly 1,123 matching indexed chunks")
    ordered = [entry for _, entry in sorted(by_id.items())]
    return by_id, by_chunk, ordered


def display(hit):
    return {field: getattr(hit, field) for field in (
        "rank", "chunk_id", "record_id", "title", "url", "score", "fusion_score",
        "dense_rank", "dense_score", "sparse_rank", "sparse_score",
    )}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reference", type=Path, default=HERE / "oracle-upstream")
    parser.add_argument("--corpus", type=Path, default=HERE / "seed-corpus.json.gz")
    parser.add_argument("--overlay", type=Path, default=HERE / "payload-metadata.mjs")
    parser.add_argument("--dense-fixture", type=Path,
                        help="JSON object: question -> ordered list of {id OR chunk_id, score}")
    argv = parser.parse_args()
    for key in CONFIG_KEYS:
        os.environ.pop(key, None)
    sys.path.insert(0, str(argv.reference.resolve()))
    from app import config
    from app.chat.generator import generate_answer
    from app.retrieval.query_processor import MetadataFilters
    from app.retrieval.retriever import BM25SparseIndex, Retriever, matches_filters
    from app.retrieval.vector_store import PAYLOAD_FIELDS, point_id
    by_id, by_chunk, ordered = load_payloads(argv.corpus, argv.overlay, PAYLOAD_FIELDS, point_id)
    sparse = BM25SparseIndex(ordered, source="pinned_deployment_payload_replay")
    fixtures = json.loads(argv.dense_fixture.read_text()) if argv.dense_fixture else None
    if fixtures is not None and not isinstance(fixtures, dict):
        raise ValueError("Dense fixtures must be keyed by the exact question")
    cases = [(question, scenario) for question in QUERIES
             for scenario in (("supplied_fixture",) if fixtures is not None else ("no_dense", "synthetic_best_rank"))]
    max_rrf = 2 / (config.RRF_K + 1)
    assert config.RETRIEVAL_MODE == "hybrid" and max_rrf < config.MIN_SCORE
    rows = []
    for question, scenario in cases:
        class MockEmbedder:
            def embed_query(self, query):
                return [0.0] * config.EMBEDDING_DIM

        class ReplayStore:
            def search(self, vector, top_k, min_score=None, **kwargs):
                filters = MetadataFilters(**kwargs)
                if scenario == "no_dense":
                    return []
                if scenario == "synthetic_best_rank":
                    candidates = sparse.search(sparse_query, top_k=1, filters=filters)
                    return [{**row, "score": 1.0} for row in candidates]
                exact = []
                for candidate in fixtures[question]:
                    payload = by_id[candidate["id"]] if "id" in candidate else by_chunk[candidate["chunk_id"]]
                    score = float(candidate["score"])
                    if not math.isfinite(score):
                        raise ValueError("Fixture has a non-finite dense score")
                    if (min_score is None or score >= min_score) and matches_filters(payload, filters):
                        exact.append({**payload, "score": score})
                return exact[:top_k]

        retriever = Retriever(embedder=MockEmbedder(), vector_store=ReplayStore(), sparse_index=sparse,
                             fail_open=False)
        sparse_query = retriever.query_processor.process(question).sparse_query
        result = retriever.retrieve(question)
        assert not result.errors, result.errors
        calls = []

        def fake_llm(messages):
            calls.append(messages)
            return "unexpected upstream model call [1]"

        gen = generate_answer(question, result.to_retrieved_chunks(), fake_llm, "ar",
                              message_id="e00-reference-replay")
        assert result.hits, f"Expected corpus evidence for {question!r}"
        assert max(hit.score for hit in result.hits) <= max_rrf
        assert gen.refused and not gen.citations and not calls
        rows.append({
            "case": question, "dense_source": scenario,
            "processed_query": result.query.model_dump(mode="json"),
            "selected": [display(hit) for hit in result.hits],
            "result_status": result.result_status, "refused": gen.refused,
            "llm_calls": len(calls), "citations": gen.model_dump(mode="json")["citations"],
        })
    print(json.dumps({
        "upstream_commit": UPSTREAM, "note": "Storage-seam replay, not live model or backend parity",
        "indexed_corpus_size": sparse.size, "corpus_sha256": CORPUS_SHA,
        "rrf_k": config.RRF_K, "max_two_rank_rrf": max_rrf, "generation_min_score": config.MIN_SCORE,
        "rows": rows,
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
