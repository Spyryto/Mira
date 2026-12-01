# CI consolidation

Baseline: PR #236 (2026-12-01), IDE-only change. The compiler workflow took about
210 s, of which about 143 s were benchmarking/profiling. Studio build took
171 s, Windows packaging 61 s, SDK Linux 43 s and Windows 69 s, full-stack 13 s.
These are one run's wall-clock job durations, not a statistical baseline.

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
