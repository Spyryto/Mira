# Mira portable SDK — 0.110.1

Use the same ZIP on Windows and Linux. You need Node 22+ or PHP CLI 8.3+
with mbstring and proc_open on PATH. The SDK runs directly from its folder.

## Extract once

Download the ZIP and its checksum from [SDK 0.110.1 Releases](https://github.com/Spyryto/Mira/releases/tag/sdk-v0.110.1) once published. Before release, use the **Mira SDK portable** run for the reviewed revision in [GitHub Actions](https://github.com/Spyryto/Mira/actions/workflows/sdk.yml).
Download **mira-sdk-0.110.1.zip** directly and its separate
**mira-sdk-0.110.1.zip.sha256** checksum. Both are published as individual
files; the SDK needs only one extraction. Compare
`sha256sum mira-sdk-0.110.1.zip` or PowerShell `Get-FileHash mira-sdk-0.110.1.zip`
with the adjacent checksum. Verify the publisher and revision separately.

Extract **mira-sdk-0.110.1.zip** to a fresh writable folder. In a separate
project folder, run `"/home/me/Mira SDK/mira" doctor` on Linux or
`& "C:\Mira SDK\mira.cmd" doctor` in PowerShell, adjusting the path.
Expect the SDK version, selected runtime, OK and the extracted path.
If execute permissions were lost, use `sh "/home/me/Mira SDK/mira" doctor`.
The included `mira.js` and `mira.php` are local CLI entry points. No installer,
download, cache, manifest, checkout, Haxe or environment settings are required
after extraction.

Below, substitute that launcher for `mira`, or optionally add the extracted
folder to PATH for this shell with `export PATH="/home/me/Mira SDK:$PATH"`
or `$env:Path = "C:\Mira SDK;" + $env:Path`.

The 0.110.1 SDK uses the 0.110 language syntax. It distributes the versioned ZIP and checksum directly, without an outer archive. The [historical 0.110 bootstrap](#published-sdk-0110) is a separate compatibility path. Skip it when using the portable SDK.

On Windows, mira.cmd also accepts trusted forwarding aliases such as
`php.bat` and `node.cmd` on PATH. They must forward the fixed probe arguments
unchanged and print only the runtime's executable path. Mira then invokes
the executable directly, including for cross-target runs. Aliases requiring
extra runtime flags or environment setup for every invocation need a working
direct executable on PATH instead. Quote paths containing spaces or shell
characters, for example `mira run "My demo & tests.mira" php`.

## First program

```text
mira help
mira version
mira doctor
mira new hello hello.mira
mira check hello.mira
mira run hello.mira
```

Expect 0.110.1, the selected host and SDK path with OK, then OK and **150**.
Open hello.mira to change the hours or rate. For a diagnostic, save
`value (Integer) = "wrong";` as bad.mira. Run `mira build bad.mira js`.
Expect “Type check: expected Integer, got Text”, nonzero exit and no bad.mjs.
Success exits zero. Choose a fresh output name if a file exists.

With both runtimes available, try each target explicitly.

```text
mira run hello.mira js
mira run hello.mira php
mira build hello.mira js
node hello.mjs
mira build hello.mira php
php hello.php
```

Each execution prints 150. An optional output filename follows the build
target. The launcher prefers compatible Node (default js), then PHP (default
php). Build either target on either host. Running requires the target runtime.
If doctor fails, check runtime versions, PHP extensions and extraction.
To choose the compiler host directly use `node "/path/to/sdk/mira.js" help`
or `php "/path/to/sdk/mira.php" help` and substitute any command for help.

## Try a GUI

```text
mira new counter counter.mira
mira check counter.mira gui
mira web counter.mira site
mira serve counter.mira 8765
```

Visit http://127.0.0.1:8765/ and click +1 twice to go from 0 to 2.
Stop with Ctrl+C. Use a free port from 1024 through 65535 (default 8765).
Serve builds a temporary site on loopback. Web writes three static files.
Templates and site files are never replaced. Legacy lib/ imports prefer
project files, then use the extracted SDK. Module symlinks are unsupported.
Use `mira check FILE.mira [console|gui]`. The default `console` matches run
and build (log only). Select `gui` for web and serve (log, alert and render).
For example, `alert "hello";` passes the GUI check and fails the console check.
Neither profile enables arbitrary native externs.
Only run trusted projects. Checking does not sandbox generated programs.
For native providers see [checked compilation](#checked-compilation-and-native-externs).

## Published SDK 0.110

These optional instructions apply only to the original 0.110 release.

Download [mira.js](https://github.com/Spyryto/Mira/releases/download/sdk-v0.110/mira.js)
or [mira.php](https://github.com/Spyryto/Mira/releases/download/sdk-v0.110/mira.php).
Run **one** matching install command below with HTTPS access (PHP needs OpenSSL).
It fetches the JSON bundle and checksum. Offline, also download
[mira-sdk.json](https://github.com/Spyryto/Mira/releases/download/sdk-v0.110/mira-sdk.json)
and [its checksum](https://github.com/Spyryto/Mira/releases/download/sdk-v0.110/mira-sdk.json.sha256)
and pass the local JSON path after install. The published scripts can install
implicitly and their convenience commands compile unchecked. The portable ZIP has
no install command. The separate legacy CI artifact is for compatibility tests only.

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

### Legacy command reference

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
by `info` or use the extracted ZIP root (quote paths containing spaces). Type-check the portable example:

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

## 0.110 — numeric inference and structural joins

This version includes the documentation consolidation prepared in 0.109.1
(PR #392) and the integrated N2/N3 type-checker changes (PRs #389/#391).
It is an intentional pre-1.0 change to inferred types, not a fully
backward-compatible patch. No new syntax, emitter, runtime or dependency.
The [SDK 0.110 release](https://github.com/Spyryto/Mira/releases/tag/sdk-v0.110)
was published on 22 December 2026 through the intentional distribution workflow.
Versioned 0.110 bootstrap assets default to 0.110. The bootstrap scripts in the
source checkout are still pinned to 0.109 unless `MIRA_VERSION` overrides it;
use the versioned release assets or explicitly select 0.110 and verify with `info`.
For future releases, candidate artifacts are for verification only until exact-main
CI and user review are complete.

## Migrating checked programs from 0.109

Only the legacy published 0.110 bootstrap convenience commands are unchecked.
The portable SDK checks programs with the selected host declarations. Use the direct checked compiler on the copied workspace,
including imported modules, host declarations and public types. Inspect the
JSON type report before and after the upgrade; do not automatically rewrite
every integer literal to a decimal.

| Source | Inferred type in 0.110 |
| --- | --- |
| `2` | `Integer` (portable integer literal) |
| `2.0` | `Number` |
| `6 / 2` | `Integer` (when exactness and portability are proved) |
| `5 / 2`, `6 / 2.0` | `Number` |
| `[1, 2.5]`, `[2.5, 1]` | `[Number]` |

An all-Integer list remains Integer; no automatic Number-to-Integer
conversion or nominal rebranding. For checked immutable closed records and
lists, compatible numeric leaves may join; shared flexible numeric bounds
are resolved before the ordinary solver commits. Open rows, mixed-variance
groups, unrelated nominal/refinement types, and arbitrary constraints are
not a promise of general symmetric inference.

For example, code that used to infer `Option (Number)` from `Some: 2`
now infers `Option (Integer)`. Set the domain at the producer, before the
nominal value is built:

```mira
Option (T) :: Some (T) | None;
consume: o (Option (Number)) = match: o {some: {x | x}, none: {| 0.0}};
value (Option (Number)) = Some: 2;
result = consume: value;
```

A direct `consume: (Some: 2)` is also checked in its expected context.
Do not cast or retag an existing Option(Integer). Explicitly declare the
numeric domain of durable state, record models, View state and module exports
when those fields must accept fractional numbers. The existing typed RPC
wire subset accepts Number but not Integer: retain the Number boundary
(e.g. use 0.0 for a Number-valued discount), not a new protocol conversion.
Native extern signatures remain trusted declarations; review inferred
generic arguments and keep explicit Number signatures at boundaries.

### Checked numeric quickstart

The installed `quickstart/numeric.mira` uses the existing
`extern-host.json` and an explicit trusted native print provider. Run these
from a writable copy of the quickstart:

    node "/path/to/installed-sdk/compiler/mira.cjs" numeric.mira --check-json --host extern-host.json
    php "/path/to/installed-sdk/compiler/php/index.php" numeric.mira --check-json --host extern-host.json
    node "/path/to/installed-sdk/compiler/mira.cjs" numeric.mira js numeric.mjs --checked --host extern-host.json
    php "/path/to/installed-sdk/compiler/php/index.php" numeric.mira php numeric.php --checked --host extern-host.json
    node numeric.mjs
    php numeric.php

Both outputs (one value per line): 2, 3, 2.5, 4, 2.5. Both `left:` and
`right:` infer `(Integer) -> {a: Integer, b: Number, n: Number}`. Remove the
annotation on `value` or append `bad = left: 4.5;` in a copy: checked
compilation must reject the change. These commands do not require a repository
checkout or an internet connection once the archive is installed.

To keep the previous SDK available, leave its version directory intact and
select the older version before running the bootstrap. For example, on POSIX
shells: `MIRA_VERSION=0.109 node mira.js info`; on PowerShell:
`$env:MIRA_VERSION = '0.109'; node mira.js info`; on cmd.exe:
`set MIRA_VERSION=0.109` and then `node mira.js info`. Repeat with `php mira.php`
for the PHP bootstrap. Select MIRA_VERSION=0.110 explicitly to return to 0.110; clearing it
returns to the bootstrap's own default (0.110 in versioned release assets, 0.109 in the source checkout). Use `info` to confirm the version and cache. No automatic migration or
modification of your source files is performed. See the
[type-checker migration guide](../docs/type-checker.md#mira-0110-numeric-migration).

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
