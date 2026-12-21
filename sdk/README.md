# Mira SDK — Kaizen 0 (experimental)

## 0.109.1 — documentation consolidation

This patch packages the offline Markdown reference and manuals, the checked
native-extern quickstart, and the complete operational guide introduced by
PR #392. It changes no language semantics or runtime behavior. The versioned
release assets default to 0.109.1; the source checkout remains pinned to the
previously published 0.109 unless MIRA_VERSION overrides it.

Two bootstrap scripts, same commands; no npm/Composer dependency at runtime.
The JavaScript host requires Node 22+, the PHP host PHP CLI 8.3+ (proc_open,
HTTPS streams with OpenSSL enabled for downloads). The Node bootstrap works in CommonJS and ES module projects.

Set MIRA_VERSION to select a version, MIRA_HOME to choose a cache directory.
Release assets default to their own version, cached in ~/.mira/versions/<version>.
Source checkout bootstraps retain a pinned previously released default. No silent update. A release contains
mira-sdk.json, mira-sdk.json.sha256, mira.js, mira.php. SHA-256 detects
corruption, not a malicious release publisher. Only use trusted releases.
Offline: install /path/to/mira-sdk.json with the adjacent .sha256 file.
The JSON archive avoids platform-specific ZIP extraction dependencies.

    node mira.js install
    php mira.php install

Copy the installed quickstart directory to a writable workspace (including
lib/gui.mira: it is real source, not a magical import). From that workspace:

    node /path/to/mira.js run hello.mira
    php /path/to/mira.php run hello.mira
    node /path/to/mira.js build hello.mira php
    php /path/to/mira.php build hello.mira js
    php hello.php
    node hello.mjs

All four runs (the two `run` commands and the two generated programs) print 150,
possibly preceded by the install/cache notice. The JS bootstrap defaults to JS;
the PHP bootstrap defaults to PHP. Either can generate either target, but `run`
requires the chosen runtime on PATH. `build` emits standalone console code for
this log capability (it can replace an existing output file).

    node /path/to/mira.js web counter.mira site
    php /path/to/mira.php serve counter.mira 8765

Open http://127.0.0.1:8765/ for serve, then Ctrl+C to stop. The web output is
three static files; publish them on any static web server. The counter uses
the real existing Mira renderer. No compiler in the browser required.
serve listens on loopback only. Use trusted sources; this is not a sandbox.

Current scope: log and basic GUI, not general-purpose project manifests,
filesystem/HTTP capability packaging, checked GUI compilation or Cozy offline.
The PHP compiler host and both local GUI servers are verified by CI. The release workflow publishes a version after Windows and Linux checks and does not overwrite an existing release.


## Command reference

| Command (after `node mira.js` or `php mira.php`) | Purpose |
| --- | --- |
| `info` | Print selected version and cache directory without installing. |
| `install [bundle.json]` | Install the selected release, or a local archive with adjacent checksum. |
| `run FILE.mira [js\|php]` | Compile and run a console program in a temporary directory. |
| `build FILE.mira [js\|php] [output]` | Build console code; defaults to FILE.mjs or FILE.php. |
| `web FILE.mira DIRECTORY` | Create the static site (fails if any of the three output files exists). |
| `serve FILE.mira [port]` | Serve the generated site on localhost; default 8765, ports 1024–65535. |

Use `info` to locate the installation, normally `~/.mira/versions/<version>`
(`%USERPROFILE%\.mira\versions\<version>` on Windows). Set `MIRA_HOME` and
`MIRA_VERSION` before invoking the bootstrap to choose a different cache or
version. To work offline, download the bootstrap, archive and checksum together
once, install from the local JSON path and keep the installed version.

## Checked compilation and native externs

The bootstrap convenience commands use their fixed console/GUI manifests;
they are not a general checked-project CLI and do not grant native extern access.
The same installed SDK includes both native compiler hosts. No checkout or Haxe
toolchain is required to use them.

Copy the entire installed `quickstart` directory to a writable workspace.
From the copy, replace `/path/to/installed-sdk` with the actual directory printed
by `info` (quote paths containing spaces). Type-check the portable example:

    node "/path/to/installed-sdk/compiler/mira.cjs" extern.mira --check-json --host extern-host.json
    php "/path/to/installed-sdk/compiler/php/index.php" extern.mira --check-json --host extern-host.json

The JSON contains `ok: true`, types and diagnostics. Compile explicitly checked:

    node "/path/to/installed-sdk/compiler/mira.cjs" extern.mira js extern.mjs --checked --host extern-host.json
    php "/path/to/installed-sdk/compiler/php/index.php" extern.mira php extern.php --checked --host extern-host.json
    node extern.mjs
    php extern.php

Both generated programs print:

    [1,2,3]
    ["a","b"]

The sample uses a generic concat and a generic native print with the ordinary
Mira signature syntax. Change `with: [3]` to `with: ["wrong"]` in a copy and
the checker rejects the incompatible element types. Remove `--checked` on
compilation or omit the host manifest and the extern is rejected.

`extern-host.json` explicitly grants `{"allowExterns":true}`. **Only use this
with trusted source and dependencies.** The checker verifies Mira signatures
and their instantiations; it cannot prove the native code honors the signature
or restrict its effects. The documented native print is the program's explicit
output provider; a raw direct compiler invocation does not install the SDK
console host automatically.

The underlying compiler accepts:

    COMPILER FILE.mira js|php [output] [--checked] [--tree-shake] [--host manifest.json] [--bindings bindings.json] [--module-root directory]
    COMPILER FILE.mira --tokens|--check|--check-json|--interfaces|--usages [output] [--host manifest.json]

Here COMPILER is one of the two commands above ending in the compiler filename.
`--tree-shake` and `--profile` require checked compilation; `--locations` returns
generated locations with emitted code (JSON). `--benchmark FILE.mira js|php
iterations` runs the compiler benchmark. See the [language reference](../docs/reference/language.md)
and [native extern guide](../docs/externs.md) for the contract and further examples.

## Offline documentation

After installation open the SDK root `README.md` and these Markdown files with
any text or Markdown reader (no internet needed):

- [Language reference](../docs/reference/language.md), generated for the installed version.
- [Executable examples](../docs/reference/examples.md), generated from the tested catalogue.
- [Reference index and compiler API](../docs/reference/README.md).
- [Syntax](../docs/syntax.md), [type checker](../docs/type-checker.md),
  [module design](../docs/module-design.md), [core library](../docs/core-library.md).
- [Native interoperability](../docs/externs.md), [GUI](../docs/gui-rendering.md),
  [browser interop](../docs/browser-interop.md), [CI and distribution](../docs/ci.md).

The archive includes the repository's Markdown manuals, not a live Studio or
Mira Doc browser installation. External links, repository source links,
benchmark artifacts and interactive previews may require going online.
The generated catalogue examples are verified in the repository CI; SDK tests
exercise the shipped quickstarts locally on both compiler hosts and targets.
Advanced examples may need additional host capabilities not packaged by this
experimental bootstrap.

### Log tipizzato

I manifest console e GUI dichiarano `log` con firma universale `(a) -> a`. Il provider SDK stampa il valore e lo restituisce invariato; il formato testuale rimane quello del target. Una firma non valida è un errore in modalità checked; non viene introdotto alcun runtime di tipizzazione.

### Intentional SDK releases

Ordinary pushes to main do not run SDK distribution. The permanent `sdk-release`
branch is a distribution pointer, not a development branch. After the approved
release version is integrated, select the exact main commit whose push CI has
completed successfully (not a subsequent generated-docs-only bot commit).
Advance `sdk-release` to that SHA with a non-forced fast-forward, e.g. through
the GitHub connector. Do not merge development work into this branch.

The existing SDK workflow checks that the revision belongs to main and that
its compiler, full-stack and Studio push workflows succeeded, plus reference
and performance workflows when present. It then builds and tests the SDK on
Linux and Windows; only after both pass does it publish the versioned
`sdk-v<version>` GitHub release. The pointer can be initialized once at an older
main revision, then advanced to the chosen verified revision. The manual main
workflow and tag-triggered verification remain available. No tag or release is
created by a PR build. Repeated publication of an existing version is a no-op.
