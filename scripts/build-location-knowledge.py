"""Build structured NTI location records from the published Contact Us page snapshot."""
import hashlib
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "dist/contact_us.html"
MANIFEST = ROOT / "scripts/location-manifest.json"
OUTPUT = ROOT / "src/chat/reliability/locations.json"

def contact_parser():
    spec = importlib.util.spec_from_file_location(
        "build_contact_chunks", ROOT / "scripts/build-contact-chunks.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.ContactChunks

def main():
    if not SOURCE.is_file():
        raise FileNotFoundError(f"Published Contact Us snapshot not found: {SOURCE}")
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    source_bytes = SOURCE.read_bytes()
    parser = contact_parser()()
    parser.feed(source_bytes.decode("utf-8"))
    by_name = {name: address for name, address in parser.rows}
    if len(by_name) != len(parser.rows):
        raise ValueError("Duplicate location names in the published Contact Us page")

    expected_names = {row["name"] for row in manifest["locations"]}
    actual_names = set(by_name)
    if actual_names != expected_names:
        missing = sorted(expected_names - actual_names)
        added = sorted(actual_names - expected_names)
        raise ValueError(f"Contact Us location manifest mismatch; missing={missing}, added={added}")

    records = []
    ids = set()
    for item in manifest["locations"]:
        if item["id"] in ids:
            raise ValueError(f"Duplicate location ID: {item['id']}")
        ids.add(item["id"])
        if item["kind"] not in ("nti_premises", "creativa_hub"):
            raise ValueError(f"Unsupported location kind: {item['kind']}")
        if not item.get("city") or not item.get("city_ar"):
            raise ValueError(f"Missing structured city identity: {item['id']}")
        records.append({
            "id": item["id"],
            "kind": item["kind"],
            "name": item["name"],
            "address_raw": by_name[item["name"]],
            "city": item["city"],
            "city_ar": item["city_ar"],
            "source_url": manifest["source_url"],
            **({"aliases": item["aliases"]} if item.get("aliases") else {})
        })

    counts = {
        kind: sum(row["kind"] == kind for row in records)
        for kind in ("nti_premises", "creativa_hub")
    }
    if counts != manifest["expected"]:
        raise ValueError(f"Location counts changed: expected {manifest['expected']}, found {counts}")

    result = {
        "data_version": hashlib.sha256(source_bytes).hexdigest(),
        "source_url": manifest["source_url"],
        "expected": manifest["expected"],
        "locations": records
    }
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Built {len(records)} structured location records from {manifest['source_url']} ({counts})")

if __name__ == "__main__":
    main()
