"""Evaluate the unchanged, pinned Python query processor on JSON fixtures."""
import json
from pathlib import Path
import sys

reference = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / "integration/team-baseline/reference"
sys.path.insert(0, str(reference))
from app.retrieval.query_processor import (  # noqa: E402
    QueryProcessor,
    detect_language,
    normalize_arabic_for_lexical,
    normalize_query,
    tokenize_for_lexical,
)

results = []
for case in json.load(sys.stdin):
    q = case["query"]
    processor = QueryProcessor(**case.get("processor", {}))
    answer = processor.process(q, **case.get("options", {}))
    result = {"processed": answer.model_dump(), "hard_filters": answer.filters.to_vector_store_kwargs()}
    if isinstance(q, str):
        result.update({
            "normalized": normalize_query(q),
            "lexical_normalized": normalize_arabic_for_lexical(q),
            "tokenized": tokenize_for_lexical(q),
            "language": detect_language(q),
        })
    results.append(result)
print(json.dumps(results, ensure_ascii=False))
