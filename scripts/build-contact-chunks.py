"""Extract branch-address chunks directly from the published Contact Us HTML."""
import hashlib
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

SOURCE_URL = "https://www.nti.sci.eg/contact_us.html"

class ContactChunks(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.legend = ""
        self.branch = ""
        self.in_legend = False
        self.location = False
        self.in_span = False
        self.address = []
        self.label = ""
        self.rows = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "legend":
            self.in_legend = True
            self.legend = ""
        elif tag == "i" and "fa-location-dot" in attrs.get("class", "").split():
            self.location, self.address, self.label = True, [], ""
        elif tag == "span" and self.location:
            self.in_span = True

    def handle_endtag(self, tag):
        if tag == "legend":
            self.in_legend = False
            self.branch = self.legend.strip()
        elif tag == "span":
            self.in_span = False
        elif tag == "div" and self.location:
            address = " ".join(" ".join(self.address).split())
            branch = self.label.strip().rstrip(":")
            if not branch or branch.casefold() in {"address", "telephone", "fax"}:
                branch = self.branch
            if branch and address:
                self.rows.append((branch, address))
            self.location = False

    def handle_data(self, data):
        if self.in_legend:
            self.legend += data
        elif self.location:
            if self.in_span:
                self.label += data
            else:
                self.address.append(data)

def main():
    source = Path(sys.argv[1])
    output = Path(sys.argv[2])
    parser = ContactChunks()
    parser.feed(source.read_text(encoding="utf-8"))
    # The published Contact Us page currently contains three NTI premises
    # and fourteen Creativa hubs. A changed count requires source review.
    if len(parser.rows) != 17:
        raise ValueError(f"Expected 17 published location rows (3 premises + 14 hubs), found {len(parser.rows)}")
    seen = set()
    with output.open("w", encoding="utf-8") as f:
        for branch, address in parser.rows:
            digest = hashlib.sha256(branch.casefold().encode("utf-8")).hexdigest()[:16]
            point_id = "contact-location-" + digest
            if point_id in seen:
                raise ValueError("Duplicate branch heading: " + branch)
            seen.add(point_id)
            text = f"Branch: {branch}\nPublished address: {address}"
            row = {
                "point_id": point_id,
                "chunk_id": "contact-us:" + digest,
                "title": "NTI Contact Us — " + branch,
                "text": text,
                "source_url": SOURCE_URL,
                "record_type": "location",
                "section_type": "address",
                "language": "ar" if re.search(r"[\u0600-\u06ff]", text) else "en",
                "metadata": {"location_evidence": True}
            }
            f.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"Extracted {len(seen)} address chunks from {SOURCE_URL}")

if __name__ == "__main__":
    main()
