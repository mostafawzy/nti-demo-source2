import unittest

from scripts.build_contact_chunks import ContactChunks


class ContactChunkExtractionTests(unittest.TestCase):
    def test_creativa_hubs_use_their_span_labels_not_shared_fieldset_legend(self):
        cards = "".join(
            f'<div><i class="fa-location-dot"></i><span>NTI Hub {index}</span> Published address {index}</div>'
            for index in range(1, 15)
        )
        html = (
            '<fieldset><legend>Nasr City</legend><div><i class="fa-location-dot"></i>'
            '<span>Nasr City</span>5 Mahmoud El Miligui Street</div></fieldset>'
            '<fieldset><legend>Smart Village</legend><div><i class="fa-location-dot"></i>'
            '<span>Smart Village</span>KM 28 Cairo Alexandria Desert Road</div></fieldset>'
            '<fieldset><legend>New Capital</legend><div><i class="fa-location-dot"></i>'
            '<span>New Capital</span>B04 Knowledge City</div></fieldset>'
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
