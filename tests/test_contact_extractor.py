import json
import unittest
from pathlib import Path

import importlib.util

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("build_contact_chunks", ROOT / "scripts/build-contact-chunks.py")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)
ContactChunks = MODULE.ContactChunks


class ContactChunkExtractionTests(unittest.TestCase):
    def test_runtime_location_records_match_the_published_html_snapshot(self):
        root = Path(__file__).resolve().parents[1]
        parser = ContactChunks()
        parser.feed((root / "dist/contact_us.html").read_text(encoding="utf-8"))
        data = json.loads((root / "src/chat/reliability/locations.json").read_text(encoding="utf-8"))
        self.assertEqual(len(parser.rows), 17)
        self.assertEqual(
            parser.rows,
            [(row["name"], row["address_raw"]) for row in data["locations"]],
        )
        self.assertEqual(data["expected"], {"nti_premises": 3, "creativa_hub": 14})

    def test_creativa_hubs_use_their_span_labels_not_shared_fieldset_legend(self):
        cards = "".join(
            f'<div><i class="fa-location-dot"></i><span>NTI Hub {index}</span> Published address {index}</div>'
            for index in range(1, 15)
        )
        html = (
            '<fieldset><legend>Nasr City</legend><div><i class="fa-location-dot"></i>'
            '<span>Address:</span>5 Mahmoud El Miligui Street</div></fieldset>'
            '<fieldset><legend>Smart Village</legend><div><i class="fa-location-dot"></i>'
            '<span>Address:</span>KM 28 Cairo Alexandria Desert Road</div></fieldset>'
            '<fieldset><legend>New Capital</legend><div><i class="fa-location-dot"></i>'
            '<span>Address:</span>B04 Knowledge City</div></fieldset>'
            '<fieldset><legend>Creativa</legend>' + cards + '</fieldset>'
        )
        parser = ContactChunks()
        parser.feed(html)

        self.assertEqual(len(parser.rows), 17)
        names = [name for name, _ in parser.rows]
        self.assertEqual(len(set(names)), 17)
        self.assertEqual(names[3], "NTI Hub 1")
        self.assertEqual(names[-1], "NTI Hub 14")
        self.assertTrue(all(address for _, address in parser.rows))


if __name__ == "__main__":
    unittest.main()
