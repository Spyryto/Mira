# Mira for VS Code (experimental)

First installable language extension for Mira 0.109.1. Syntax coloring,
diagnostics on unsaved documents, and checked global/local value completions
through the standard Language Server Protocol.

Install the verified VSIX using **Extensions → Install from VSIX…** or
`code --install-extension mira-language-0.1.0.vsix`. Open a `.mira` file.
The bundled language server runs locally; it does not execute your Mira program.

This increment deliberately targets individual files. It does not yet discover
project manifests, host bindings or local imported modules; code depending on
these may produce diagnostics. The current compiler may return only the first
error; incomplete syntax can suppress semantic completions. No incremental
compiler, semantic-token provider, hover, rename or formatter yet.
The compiler and shared Bridge are built from pinned revision a3169cf
(0.109.1 source build, not a downloaded release asset). A shallow clone
must fetch that revision before building. This does not depend on the
version of the current main checkout.

Build from this checkout: Haxe 4.3.7, Node 22+, Python 3.12+ and npm.
In this directory run:

```sh
npm ci --ignore-scripts
python build.py
npm run package
python test_lsp.py
```

Runtime entrypoints are compiled Mira in `dist/`. Native externs are limited
to binding individual native operations, not general JavaScript bodies.
