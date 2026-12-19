"""Package the existing compiler bridge and compile only trusted Mira sources."""
import json
from pathlib import Path
import shutil
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = HERE / "dist"
BUILD = OUT / "build"
VERSION = "0.109.1"


def run(*args, cwd=ROOT):
    subprocess.run(args, cwd=cwd, check=True)


if json.loads((ROOT / "package.json").read_text())["version"] != VERSION:
    raise SystemExit("Upgrade the VS Code compiler baseline explicitly.")
BUILD.mkdir(parents=True, exist_ok=True)
run("node", "scripts/build.mjs")
run("haxe", "studio.hxml")
# Same real checked Bridge used by Studio; generated asset, not a second parser.
shutil.copyfile(ROOT / "dist/studio/compiler.js", OUT / "compiler.cjs")
# The original Studio build assembles this source, too. No copied source in Git.
server = BUILD / "Server.mira"
server.write_text(
    (ROOT / "studio/ide/editor-services.mira").read_text(encoding="utf-8")
    + "\n" + (HERE / "Server.mira").read_text(encoding="utf-8"),
    encoding="utf-8",
)
for source, output in [(HERE / "Extension.mira", "extension.cjs"), (server, "server.cjs")]:
    run("node", str(ROOT / "dist/mira.cjs"), str(source), "js", str(OUT / output),
        "--checked", "--host", str(HERE / "host.json"), cwd=HERE)
    run("node", "--check", str(OUT / output), cwd=HERE)
