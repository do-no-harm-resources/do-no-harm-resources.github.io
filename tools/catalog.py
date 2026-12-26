"""Build only reviewed public records from the ignored private/library folder."""
import json
import re
import shutil
import sys
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]


def build(root):
    records = {}
    files = {}
    source = root / "private/library"
    if not source.is_dir():
        raise SystemExit("Private library missing. Refusing to replace the catalog.")
    for path in sorted(source.glob("*.json")):
        record = json.loads(path.read_text(encoding="utf-8-sig"))
        if record.get("approved") is not True:
            continue
        key = record["id"]
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", key) or key in records:
            raise ValueError(f"Invalid or duplicate ID in {path.name}")
        for field in ("title", "creator", "format", "summary", "reviewed", "basis"):
            if not record.get(field, "").strip():
                raise ValueError(f"Missing {field} in {path.name}")
        tags = record["tags"]
        if not isinstance(tags, list) or not any(tags):
            raise ValueError(f"Add tags to {path.name}")
        public = {k: record.get(k, "").strip() for k in
                  ("title", "creator", "year", "format", "summary", "attribution", "access")}
        public["tags"] = sorted(set(t.strip() for t in tags if t.strip()), key=str.casefold)
        if not public["tags"]:
            raise ValueError(f"Empty tags in {path.name}")
        url = record["url"].strip()
        parsed = urlsplit(url)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError(f"Expected a public HTTPS source in {path.name}")
        public["url"] = url
        if record.get("hostPDF") is True:
            pdf = source / (key + ".pdf")
            if not pdf.is_file() or pdf.is_symlink() or pdf.read_bytes()[:5] != b"%PDF-":
                raise ValueError(f"Missing or invalid PDF for {key}")
            public["file"] = "library/" + pdf.name
            files[pdf.name] = pdf
            if record.get("fullText") is True:
                from pypdf import PdfReader
                pages = [" ".join((p.extract_text() or "").split()) for p in PdfReader(pdf).pages]
                if not any(pages):
                    raise ValueError(f"{key} needs OCR or metadata-only search")
                if not all(pages):
                    print(f"{key}: some pages have no extractable text", file=sys.stderr)
                public["pages"] = pages
        elif record.get("fullText") is True:
            if not record.get("body", "").strip():
                raise ValueError(f"No approved body text for {key}")
            public["pages"] = [record["body"].strip()]
        records[key] = public

    catalog = root / "data/catalog.json"
    previous = json.loads(catalog.read_text(encoding="utf-8-sig")) if catalog.exists() else {}
    missing = previous.keys() - records.keys()
    if missing and "--allow-removals" not in sys.argv:
        raise SystemExit(f"Missing or unpublished records {sorted(missing)}. Check private/library or pass --allow-removals.")
    assets = root / "static/library"
    assets.mkdir(parents=True, exist_ok=True)
    for name, pdf in files.items():
        shutil.copyfile(pdf, assets / name)
    for key in previous.keys() - {Path(n).stem for n in files}:
        if previous[key].get("file") and re.fullmatch(r"[a-z0-9-]+", key):
            (assets / (key + ".pdf")).unlink(missing_ok=True)
    catalog.write_text(json.dumps(records, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(records)} approved resources, {len(files)} hosted PDFs")


if __name__ == "__main__":
    build(ROOT)
