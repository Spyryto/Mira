# CI consolidation

Baseline: PR #236 (2026-12-01), IDE-only change. The compiler workflow took about
210 s, of which about 143 s were benchmarking/profiling. Studio build took
171 s, Windows packaging 61 s, SDK Linux 43 s and Windows 69 s, full-stack 13 s.
These are one run's wall-clock job durations, not a statistical baseline.

## Continuous application readiness — agreed 2026-12-07

The [application-readiness principle](design-notes.md#equilibrio-e-utilizzabilita-continua-7-dicembre-2026) adds a review gate, not a new workflow or a claim of existing coverage. For significant merges, report revision-specific CI and verified sentinel paths (local GUI persistence; full-stack browser/DB/RPC; network effects; Studio/Doc), affected documented APIs, supported target/build path, performance evidence when relevant, and remaining gaps. Keep user preview review. Existing green checks are necessary, not sufficient for a scenario they do not exercise. Audit the baseline and automate missing assertions incrementally; do not silently waive a broken established application path or require a complete effect system before shipping other capabilities.

## Required correctness and publication
- Core compiler, positive/negative tests, JS/PHP checks, documentation and
  full-stack integration still run on every PR and on main. Manual runs remain available.
- Studio always builds its real PWA, all browser assertions (including responsive
  and offline checks), historic editions, IDE and the UI comparison assets.
  Official Pages and trusted PR preview workflow/artifact names are unchanged.
- Windows portable still runs on all Studio PRs and main; its artifact remains available.
- SDK verification retains both matrix checks. Only known Studio-only/documentation
  PR changes skip the expensive SDK steps; main, tags and manual runs run everything.
  Scope comes from the actual PR merge diff. An unknown input or missing diff runs all
  checks. The scope unit tests are part of core CI.
- Pure compiler/graph changes skip routine Studio/IDE screenshots, not the
  browser assertions. Other changes, main and manual runs retain screenshots.
- The experimental CSS comparison is still built and published on every run.
  Browser measurement and its report skip only clearly unrelated PR changes.
  The comparison still runs on main or manual runs.

## Performance
A separate Mira performance and knowledge profiling workflow runs on relevant
compiler/library/fixture/benchmark changes, weekly on Monday and on manual
dispatch. It keeps all original measurement and correctness assertions and the
mira-timings artifact, including the actual measured revision. Core builds keep
their own mira-build-timings artifact. Studio's inexpensive Atlas measurement
remains unchanged. The separate measurement workflow is not a universal merge
requirement; when applicable, wait for its result as well as correctness checks.

## Scope of this increment
Branch pushes no longer duplicate PR checks in the compiler and full-stack
workflows; main is still validated after merge. Obsolete PR runs are cancelled.
No runtime/compiler change. Historic builds remain uncached for now (roughly
4 s in the baseline; test cache overhead before adding infrastructure).
Cross-job build sharing, conditional full-stack/Windows packaging, and further
browser-test selection are deliberately deferred until dependency boundaries
and fresh timing data are available. No blanket skipping of tests.

## Second increment: build, verify, publish

Baseline PR #301 (2026-12-05): CLI Haxe build 405 ms, browser Haxe build
522 ms, PWA assembly 6.4 s, Studio build job 223 s, Windows packaging
52 s, full workflow path about 281 s. The separate graph profiling job
took 213 s; the core test job took 66 s.

The Studio workflow now separates assembly from validation:
- build assembles the complete PWA (including CodeMirror, both pinned
  historical editions, CSS comparison assets and the measured Mira Doc
  island report) and uploads the immutable run-local mira-studio-candidate.
- verify-static runs the original static/JS/PHP suites in parallel with
  assembly, against the same base Studio build as before. This deliberately
  repeats the inexpensive compiler build to keep pre-IDE test semantics.
- verify-browser and verify-docs download the candidate and run the original
  browser, UX, documentation, archive and offline checks. The Windows job
  downloads the same candidate and starts at the same time as those checks.
- publish waits for all five jobs before promoting the exact candidate
  to mira-studio-preview and preparing Pages. The trusted external PR
  publisher still checks the successful workflow; Windows packaging still
  uploads its independently tested package. Official deployment now also
  waits for Windows and the other checks.
- Pinned Chromium binaries use a native Actions cache on Linux in Studio;
  install --with-deps still runs to verify system dependencies. A cache miss
  is safe. No cache-hit timing claims yet.

For PRs changing only compiler source (or the cheap benchmark/Studio inputs),
the performance workflow keeps the cheap transpiler benchmark but skips the
three large graph workloads. Graph inputs, unknown/mixed paths, main,
manual and weekly runs retain the full profiling suite. Ordinary correctness
tests remain unchanged. Graph performance regressions from compiler-only
changes are thus caught by full main/weekly measurements rather than every PR.
No production compiler or runtime changes. Measure the actual new critical
path before further restructuring or claiming a speedup.

### Offline verification on isolated runners
The offline browser regression test also disconnects its fixture HTTP server
(responding 503) during the offline phase. Browser-managed GET requests for
sw.js with the Service-Worker: script header are recorded separately and
rejected, since page-level offline emulation may not cover browser update
traffic. Every other unexpected request still fails the test with its URL.
Navigation, lazy activation, stale-revision rejection and the subsequent
explicit online update checks remain intact. PR #303's first run failed by
one request; the old aggregate counter did not identify that request.

## Third increment: eliminate repeated work

PR #303 successful run (2026-12-05): Studio critical path 178 s versus
approximately 281 s for PR #301, with different changes and runner loads.
Cumulative Studio job time increased from about 274 to 371 s. The three
Linux Playwright installations still took about 32, 15 and 30 s respectively
even with a browser cache hit; IDE browser assertions took 43 s.

- Use the pinned Playwright 1.56.1 headless Chromium shell only, on Linux
  and Windows. The browser scripts already use the default headless launch.
  A real launch and page check must succeed before proceeding. Linux installs
  system dependencies on smoke failure and retries once, rather than always
  upgrading packages and installing fonts. Browser cache keys are shared with
  SDK by OS/architecture and updated to identify the shell-only installation.
  Runner fonts may differ from the previous full dependency installation;
  screenshots are review artifacts rather than pixel comparison baselines.
- The canonical CLI workflow executes every catalog fixture on JS and PHP.
  Studio validates its published catalog against the canonical manifest,
  exact composed sources, host and library references, retaining all structural
  catalog tests and all dogfood tests. Only the duplicate CLI invocations in
  the Studio job are skipped; ordinary local tests still execute them.
- No changes to the deployment gate, responsive tests, offline tests,
  Windows package tests or the language runtime. Measure warm and cold runs
  before claiming a further speedup.

## Fourth increment: separate measurements, correctness and distribution

PR #384, revision 688ab3c (2026-12-12): Haxe browser compilation 522 ms;
Studio assembly 101 s. The documentation generation stage ran Storage,
JSON and Text measurements and historical compiler builds in each of
three independent jobs. Full-stack command measurement took 112 s;
knowledge profiling about 134 s. The differential dogfood suite remains
mandatory and is not shortened or skipped.

- Ordinary Studio builds always compile current documents, build the real
  specialized JSON validator and generate size information. Temporal
  reports are explicitly marked not-measured; no synthetic or stale timings
  are displayed. Historical results with their recorded run provenance
  remain in the documents. The offline cache contains the status reports.
- The separate Soil performance workflow runs npm run docs:measure to
  generate dist/doc-measurements.json, then builds with MIRA_MEASURE_DOCS=true.
  Rendering consumes data only: it never invokes a timing workload. Evidence
  must match the Git revision, source-input fingerprint and compiler hash.
  It verifies the original measured report assertions and runs the command,
  Atlas and island benchmarks. It preserves reports, actual revision and
  rendered measured documentation as an artifact, not as the ordinary
  preview. Run manually, weekly or for changes to measurement infrastructure.
  Local opt-in: npm run docs:measure, then MIRA_MEASURE_DOCS=true npm run
  build:studio (set the environment variable in your shell). Ordinary test
  runs use the same setting as their build. The generated validator is
  always built from current sources and checked against measured metadata.
- Core and Studio static tests, including all differential JS/PHP tests,
  continue on every PR. Full-stack retains all integration tests but no
  timing workload. The duplicate inexpensive bootstrap builds remain
  for parallelism; no repeated expensive benchmarks.
- Historically, SDK verification was limited to SDK changes, tags and manual requests;
  releases were explicitly dispatched on main. The experimental SDK was
  not deleted. Windows portable is required on main, manual runs and
  PRs outside the conservative compiler/documentation/test-only scope.
  The actual #384 frontend and list library path mix does not need a
  Windows package; desktop, runtime, shared storage and unknown changes do.
  Publication tolerates only an intentionally skipped Windows check.
- Routine Studio/IDE screenshots are disabled except on manual runs;
  functional browser assertions are retained. The comparison assets
  and pinned historical editions remain part of the complete PWA;
  no unmeasured claim of archive-cache savings. Comparison browser
  interactions remain on relevant changes; screenshots and the timed
  500-update workload run only on manual Studio dispatch. Windows screenshot
  capture also follows that policy. Graph profiling uses a narrower PR scope
  and remains available weekly or manually.

The trade-off is that ordinary documentation previews no longer claim new
performance measurements. Use the measured artifact for fresh results.
This change does not restructure the large differential dogfood test;
that is a separate correctness-preserving optimization.

The completed #384 verify-static log measured 329.3 s for dogfood, of
which 324.9 s was the single C4/C6.1 test. This is now the next critical
path, not Haxe or packaging. Do not remove differential cases: profile
compilation, target subprocesses and repeated fixture construction before
partitioning or reusing their results. Initial #385 ordinary build log:
5.2 s versus #384 101.3 s (different revisions and runners).

### Review of PR #385
The 23cfab9 revision passed all six workflows. Actual log durations (seconds):
Studio build:studio 4.3 (previous #384 101.3); Studio assembly job 40.6;
verify-static 44.2; verify-browser 70.7; verify-docs 44.1;
Windows 49.3; publish 3.8. Studio elapsed about 130 s including job
handoffs. Full-stack 24.4 (previous 188.1), all 15 integration tests.
Core 380 tests; static suite 323 tests; dogfood 11 tests on the main-based
PR, not the 19 tests of the still-unmerged #384. The measured workflow
took 203.4 s, including 59.9 s measurement generation, 4.1 s rendering
and 113.3 s command measurement. Graph profiling was intentionally
triggered by the CI change (213 s), as was SDK. These are one-run
measurements, not a same-input controlled comparison.

Review fixes: restore the graph membership fixture and scope script to
performance workflow path filters; distinguish ordinary and measured
offline editions using the hash of the measurement bundle; reject
inconsistent report environment revisions and remove old evidence before
starting a new measurement. The measured bundle is committed atomically
to its local output path. Added regression checks for these invariants.
The Studio publication gate still requires the mandatory tests and
accepts skipped Windows only when scope explicitly excludes it.
No changes to compiler or dogfood semantics. Confirm required GitHub
checks/rulesets do not require path-filtered optional workflows before
merging; repository rules are outside this source review. The previous
measured reports are available as workflow artifacts, not automatic
publication on ordinary Pages.

## Intentional SDK publication (2026-12-17, PR #390)

Ordinary main pushes do not build SDK distribution. The permanent `sdk-release`
branch is a fast-forward-only distribution pointer, not a development branch.
Advance it to the exact approved main revision after successful push CI. Preflight
checks ancestry, core, full-stack and Studio workflows plus reference/performance
when present. Linux and Windows build and test the SDK before publication. From SDK 0.110,
the exact Linux artifact intended for publication is also installed and tested on
Windows using both bootstrap hosts, compiler hosts, target runtimes and browser
servers. This additional check does not rebuild Haxe or run on ordinary main pushes.
Manual dispatch on main and tag verification remain available. Existing release
tags are not republished by the workflow (not a claim of repository-level
GitHub immutable-release enforcement). See [SDK instructions](../sdk/README.md).
The [0.109 release run](https://github.com/Spyryto/Mira/actions/runs/50177990681)
passed preflight, both SDK jobs and publication. Docs packaging is tested on
SDK builds, not on every documentation-only PR.

## Codex Cloud development environment

The source of truth remains the selected Git revision and its GitHub Actions
workflows. No independent compiler, generated dependency tree, release process
or additional CI workflow is introduced. Use a reusable **private** Codex
Cloud environment named `Mira` for `Spyryto/Mira`. Configure it on web/desktop,
then select it from mobile. Install the same runtime versions as CI:

- Node.js 22 (major), Haxe 4.3.7 (exact), PHP 8.3 (minor) with PDO SQLite.
  Check the current pins with `npm run codex:verify -- --pins`; the guard reads
  the core, full-stack and Studio workflow declarations and rejects drift.
- Git with the history needed by `scripts/studio-archives.mjs`: the two
  historical revisions are pinned in that script. A shallow checkout must
  fetch those objects before building archival editions.
- For Linux, provision the runtimes in the cloud setup itself (for Haxe use
  the matching official Haxe release for the architecture; PHP 8.3 CLI and
  SQLite packages are available on Ubuntu 24.04). Ensure all tools are on
  PATH in subsequent task shells, not only in the install shell. A successful
  npm install is not evidence that the PHP target or browser is usable.
- The package scripts `ci:studio-packages` and `ci:ui-comparison-deps`
  keep the pinned CodeMirror, esbuild, Playwright and comparison packages
  shared with Studio CI. `ci:studio-deps` still installs those Studio
  packages **and** runs the existing pinned headless Chromium installer and
  real browser launch check; Linux system dependencies are installed if
  needed. The CI workflow and its required checks are unchanged.
  These direct package versions are pinned but transitive npm dependencies
  are not locked; runtime patch versions for Node/PHP follow CI.
  This is a repeatable development setup, not a byte-for-byte hermetic image.

### Three verification levels

Choose the smallest level that exercises the areas changed. These commands
reuse existing suites; no test is removed from CI.

| Level | Scope | Setup | Verification |
| --- | --- | --- | --- |
| 1 — Language | Lexer, parser, types, compiler, Soil, metaprogramming, self-hosting | Provision CI runtimes; no Studio packages or browser required | `npm run codex:core` |
| 2 — Applications | Compiled JS/PHP, GUI logic, DB/RPC, full-stack sentinel | `npm run codex:setup` and a working system Chromium/Chrome | `npm run codex:smoke` |
| 3 — Studio/browser | Studio, CodeMirror IDE, responsive UI, interactive Docs, archive and PWA/offline behavior | `npm run codex:setup:browser` | Run applicable Studio browser/static checks from `.github/workflows/studio-pages.yml` |

Level 1 verifies the runtime pins, builds the real compiler, regenerates the
canonical reference and runs the exact core test list shared with CI.
Level 2 adds the existing full-stack suite, which uses a real system
Chromium/Chrome through Chrome DevTools Protocol directly, not Playwright.
The test auto-detects common browser executables; use `CHROME_BIN` to select
an installed executable when necessary. Level 2 setup installs the same
npm package set as CI (including the Playwright **library**, not its browser
binary). It does not install a system browser; provision one if absent.
Level 3 adds the pinned Playwright Chromium headless shell, using the same
installer and real launch assertion as CI. It is not a second test runner.

### Setup and first verification

In Codex: Work in > Cloud > Create environment > select `Spyryto/Mira`.
Provision the CI runtimes and run the chosen setup on a checkout containing
this change. For routine work in the reusable environment:

```sh
npm run codex:setup
npm run codex:smoke
```

For language-only work, `npm run codex:core` suffices for local verification;
for Studio/browser work, opt in explicitly:

```sh
npm run codex:setup:browser
npm run build:studio
node scripts/build-ui-comparison.mjs
node scripts/test-ide-history.mjs
npm run build:ide
node scripts/test-ide-fields.mjs
node scripts/test-ide-workspace.mjs
node scripts/test-studio-desktop.mjs
node scripts/studio-archives.mjs
```

Then run the applicable browser checks from the Studio workflow, including
the IDE, responsive UI, archives, interactive Docs and offline tests. Run
applicable SDK/packaging checks when their scope requires them. The setup
command alone does not run those tests.

**Troubleshooting:** HTTP 403 `Domain forbidden` during Playwright's browser
download (observed with `cdn.playwright.dev` and
`playwright.download.prss.microsoft.com`) is a network-policy/download
failure, not a Mira compiler failure. Grant only the approved download
domains and any actually required redirect destinations in setup. The npm
esbuild postinstall warning is a separate issue: verify that esbuild can
execute. No deployment/release secrets, unrestricted agent Internet or new
hosted service is required. A working system Chromium may support
preliminary checks with Playwright's explicit executable path, but it does
not establish compatibility with the pinned Playwright browser. Do not
substitute it in CI or disable the launch checks. If the optional download
is blocked, report the level-3 checks as unavailable in Cloud while using
levels 1/2 as applicable and the unchanged GitHub CI for authoritative
browser validation.

Ordinary setup does not run benchmarks, SDK distribution, Windows packaging
or publishing. Local verification is deliberately not the entire merge gate:
run the exact branch's applicable CI and verify the revision of the preview.
Cached/published environments can preserve dependencies but after checkout
or refresh repeat the guard/build and the affected tests. Republish after
installation requirements change; never commit dist or node_modules.

### GitHub handoff (experimental until verified)

The current reusable Cloud environment and the GitHub-triggered integration
may use separate configuration. The latter uses Codex Cloud (Legacy) at the
time of this note. Enable the GitHub integration only for Mira, select the
Mira legacy environment if required, and configure the same CI runtime and
setup commands. Legacy setup may run on the default branch before checking
out the task's branch. While this change remains unmerged, configure the
runtimes from main's CI and execute the new npm commands in the selected
candidate branch, not in an older main checkout. Do not merge to bootstrap
the experiment.

A manual `@codex review` on PR #397 at revision `0828790` completed
without findings on 2026-12-21 ([review receipt](https://github.com/Spyryto/Mira/pull/397#issuecomment-7919602524)).
This establishes review integration, not the ability to delegate arbitrary
development work. A separate development request had not received a reply
when checked. Do not infer the environment or execution capability from
the review alone.

Use a single read-only handoff on a test PR: ask Codex to report the PR's
head SHA and the documented CI pins, without changing files, branches, PR
state, credentials or releases. Check that the reply/task is actually from
the configured Codex integration and matches the requested revision. If no
task is created or the integration reports a missing environment, do not
assume delegation works or repeatedly mention the bot. Use the published
Cloud environment directly from Codex, give it the PR URL/branch and report
back through GitHub. Start larger tasks only after reviewing the first
handoff result. No merge without user approval.

A normal handoff must specify base/branch and exact revision, acceptance
criteria, existing primitives to preserve, applicable JS/PHP checks, Mira
Docs changes and stopping criteria. Codex reports observed test results and
commits/PR links; ChatGPT reviews the diff and CI; Spyryto decides about
grammar/semantic choices, preview approval and integration.
