from zipfile import ZipFile

import pytest

from infrastructure.package_frontend import package


@pytest.fixture
def build(tmp_path):
    dist = tmp_path / "dist"
    assets = dist / "assets"
    assets.mkdir(parents=True)
    (dist / "index.html").write_text(
        '<script src="/assets/app.js?v=1"></script><link rel="stylesheet" href="./assets/styles.css">'
        '<link rel="modulepreload" href="assets/vendor.js">')
    (assets / "app.js").write_text('import("./lazy.js")')
    for name in ("vendor.js", "styles.css", "lazy.js"):
        (assets / name).write_text("/* fixture */")
    return dist, tmp_path / "out/site.zip"


def test_paths_and_contents(build):
    dist, output = build
    assert package(dist, output) == 5
    with ZipFile(output) as archive:
        assert "index.html" in archive.namelist()
        assert "assets/app.js" in archive.namelist()
        assert all("\\" not in name and not name.startswith("/") for name in archive.namelist())
        assert archive.read("assets/app.js") == (dist / "assets/app.js").read_bytes()


@pytest.mark.parametrize("missing", ["index.html", "assets/app.js", "assets/styles.css",
                                     "assets/vendor.js", "assets/lazy.js"])
def test_missing_asset_preserves_prior_archive(build, missing):
    dist, output = build
    package(dist, output)
    before = output.read_bytes()
    (dist / missing).rename(dist.parent / "omitted")
    with pytest.raises(ValueError, match="Missing"):
        package(dist, output)
    assert output.read_bytes() == before


@pytest.mark.parametrize("file", [".env", "credentials.json", "assets/secret.js",
                                  "assets/app.js.map", "assets/.env.local", "assets/private.pem"])
def test_unexpected_files(build, file):
    dist, output = build
    (dist / file).write_text("test")
    with pytest.raises(ValueError, match="Unexpected"):
        package(dist, output)


def test_reject_embedded_key_marker(build):
    dist, output = build
    (dist / "assets/app.js").write_text("GEMINI_API_KEY")
    with pytest.raises(ValueError, match="sensitive"):
        package(dist, output)
