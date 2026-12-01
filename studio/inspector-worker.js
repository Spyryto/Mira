import { executeInspector, astSnapshot } from './inspector-host.js';

self.onmessage = async event => {
  try {
    const {code, ast, mode} = event.data ?? {};
    // The historical editable reducer is still available in Workbench.
    // IDE only runs the precompiled checked function with normalized AST data.
    const stats = mode==='checked'
      ? (await import('./ast-stats.js')).ast_report(astSnapshot(ast))
      : executeInspector(code,ast);
    self.postMessage({ok: true, stats});
  } catch (error) {
    self.postMessage({ok: false, message: String(error?.message ?? error)});
  }
};
