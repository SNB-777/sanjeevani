"""Build and verify the static Amplify archive with Python 3.13."""
import hashlib
from html.parser import HTMLParser
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "frontend/dist"
OUTPUT = ROOT / "deployment-artifacts/amplify/sanjeevani.zip"


class EntryPage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.refs = set()

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        rel = (fields.get("rel") or "").lower().split()
        if tag == "script" and "src" in fields:
            self.add(fields["src"], ".js")
        elif tag == "link" and "stylesheet" in rel:
            self.add(fields.get("href"), ".css")
        elif tag == "link" and ("modulepreload" in rel or "preload" in rel):
            self.add(fields.get("href"), ".css" if fields.get("as") == "style" else ".js")

    def add(self, url, suffix):
        parsed = urlsplit(url or "")
        path = unquote(parsed.path).removeprefix("/").removeprefix("./")
        if parsed.scheme or parsed.netloc or not path.endswith(suffix):
            raise ValueError("Invalid frontend asset URL")
        self.refs.add(path)


def raise_walk_error(error):
    raise error


def package(dist=DIST, output=OUTPUT):
    if not dist.is_dir() or dist.is_symlink() or dist.is_junction():
        raise ValueError("Expected a local frontend/dist directory")
    files = {}
    for parent, dirs, names in dist.walk(on_error=raise_walk_error):
        for folder in dirs:
            child = parent / folder
            if child != dist / "assets" or child.is_symlink() or child.is_junction():
                raise ValueError("Unexpected build directory")
        for filename in names:
            path = parent / filename
            name = path.relative_to(dist).as_posix()
            if (re.search(r"(?i)^(credentials?|secrets?|tokens?|passwords?|private|env)(?:[-_.]|$)", filename)
                    or path.is_symlink() or not path.is_file() or
                    (name != "index.html" and not re.fullmatch(r"assets/[\w-]+\.(js|css)", name))):
                raise ValueError("Unexpected build file")
            data = path.read_bytes()
            if not data or re.search(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----|GEMINI_API_KEY|"
                                     rb"AWS_SECRET_ACCESS_KEY|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\w-]{35}", data):
                raise ValueError("Empty or potentially sensitive build file")
            files[name] = data

    if "index.html" not in files:
        raise ValueError("Missing root index.html")
    page = EntryPage()
    page.feed(files["index.html"].decode("utf-8"))
    page.close()
    if not any(ref.endswith(".js") for ref in page.refs) or page.refs - files.keys():
        raise ValueError("Missing entry script or linked JS/CSS asset")
    # Vite's lazy imports, worker URLs and preload dependency lists.
    for name, data in files.items():
        if name.endswith(".js"):
            for ref in re.findall(rb"""["'](?:/?assets/|\./)([\w-]+\.(?:js|css))["']""", data):
                if "assets/" + ref.decode("ascii") not in files:
                    raise ValueError("Missing referenced chunk")

    output.parent.mkdir(parents=True, exist_ok=True)
    temp = output.with_suffix(".partial")
    with ZipFile(temp, "w") as archive:
        for name, data in sorted(files.items()):
            archive.writestr(name, data, compress_type=ZIP_DEFLATED)
    with ZipFile(temp) as archive:
        if (archive.namelist() != sorted(files) or archive.testzip() is not None
                or any(archive.read(n) != files[n] for n in files)):
            raise ValueError("Archive verification failed")
    temp.replace(output)
    return len(files)


if __name__ == "__main__":
    count = package()
    print(OUTPUT.relative_to(ROOT), count, "files,", OUTPUT.stat().st_size, "bytes")
    print("SHA-256", hashlib.sha256(OUTPUT.read_bytes()).hexdigest())
