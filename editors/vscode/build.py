"""Compile trusted Mira sources with a pinned compiler source revision."""
import json
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = HERE / "dist"
BUILD = OUT / "build"
VERSION = "0.109.1"
BASELINE = "a3169cf60444fec90472f505c13f572ad04b3df1"


def run(*args, cwd=ROOT):
    subprocess.run(args, cwd=cwd, check=True)


BUILD.mkdir(parents=True, exist_ok=True)
# Archive only the existing compiler and its resources from the fixed revision.
# The extension can keep its 0.109.1 baseline while main evolves independently.
with tempfile.TemporaryDirectory(prefix="mira-vscode-compiler-") as tmp:
    temp = Path(tmp)
    archive = temp / "compiler.tar"
    run("git", "archive", "--format=tar", f"--output={archive}", BASELINE,
        "package.json", "src", "lib", "scripts/build.mjs", "build.hxml", "studio.hxml")
    compiler = temp / "source"
    compiler.mkdir()
    with tarfile.open(archive) as source:
        source.extractall(compiler, filter="data")
    if json.loads((compiler / "package.json").read_text())["version"] != VERSION:
        raise SystemExit("Incorrect pinned Mira compiler version.")
    run("node", "scripts/build.mjs", cwd=compiler)
    run("haxe", "studio.hxml", cwd=compiler)
    # Same real Bridge used by Studio; generated asset, not a second parser.
    shutil.copyfile(compiler / "dist/studio/compiler.js", OUT / "compiler.cjs")
    # The original Studio build assembles this source, too. No source copy in Git.
    server = BUILD / "Server.mira"
    server.write_text(
        (ROOT / "studio/ide/editor-services.mira").read_text(encoding="utf-8")
        + "\n" + (HERE / "Server.mira").read_text(encoding="utf-8"),
        encoding="utf-8",
    )
    for source, output in [(HERE / "Extension.mira", "extension.cjs"), (server, "server.cjs")]:
        run("node", str(compiler / "dist/mira.cjs"), str(source), "js", str(OUT / output),
            "--checked", "--host", str(HERE / "host.json"), cwd=HERE)
        run("node", "--check", str(OUT / output), cwd=HERE)
