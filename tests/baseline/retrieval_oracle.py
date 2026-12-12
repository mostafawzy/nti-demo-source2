"""Run the pinned Python retriever; replace only embedding/Qdrant with fixtures."""
import json
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "integration/team-baseline/reference"))
from app.retrieval.retriever import BM25SparseIndex, Retriever, MetadataFilters, matches_filters, _build_hit

spec = json.load(sys.stdin)
payloads = spec["payloads"]
by_id = {p["chunk_id"]: p for p in reversed(payloads)}
class Embedder:
    def embed_query(self, query):
        if case.get("fail_embedding"):
            raise RuntimeError("mock failure")
        return [1.0, 0.0]
class Store:
    def search(self, vector, *, top_k, min_score, **filters):
        if case.get("fail_dense"):
            raise RuntimeError("mock failure")
        assert vector == [1.0, 0.0]
        call_log.append(dict(top_k=top_k,min_score=min_score,filters=filters))
        return [
            {"score": score, **by_id[cid]} for cid, score in spec["dense"]
            if matches_filters(by_id[cid], MetadataFilters(**filters)) and (min_score is None or score>=min_score)
        ][:top_k]
class SparseFailure:
    source = "fixture_payloads"
    def search(self, *args, **kwargs):
        raise RuntimeError("mock failure")

results = []
for case in spec["cases"]:
    call_log = []
    sparse_index = SparseFailure() if case.get("fail_sparse") else BM25SparseIndex(payloads, source="fixture_payloads")
    retriever = Retriever(embedder=Embedder(), vector_store=Store(), sparse_index=sparse_index, fail_open=case.get("fail_open",True))
    try:
        response = retriever.retrieve(case["question"], **case.get("options",{}))
    except Exception:
        results.append({"throws":True,"calls":call_log})
        continue
    out = response.model_dump(exclude={"timings_ms","latency_ms"})
    out["errors"] = [e.split(":",1)[0] for e in out["errors"]]
    results.append({"response":out,"calls":call_log,
        "contract":[c.model_dump() for c in response.to_retrieved_chunks()]})
dense = [{"score": score, **by_id[cid]} for cid, score in spec["dense"]]
fused = retriever._fuse_rrf(dense, list(reversed(dense)), rrf_k=60, min_fusion_score=0)
selected = retriever._select_results(fused, top_k=5)
urls = [h.url for h in selected]
json.dump({"results":results,"fused":[{"id":h.chunk_id,"score":h.score} for h in fused],"urls":urls},sys.stdout,ensure_ascii=False)
