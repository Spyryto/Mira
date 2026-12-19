// The Atlas and repository audit share this intentionally lexical graph.
import {posix} from 'node:path';

export const sourceId = path => path.startsWith('src/') && path.endsWith('.hx')
  ? path.slice(4, -3).replaceAll('/', '.') : path;

export function sourceImports(paths, read) {
  const ids = new Map(paths.map(path => [sourceId(path), path]));
  return paths.map(path => {
    const text = read(path);
    const imports = new Set();
    const id = sourceId(path);
    if (path.endsWith('.hx')) {
      for (const match of text.matchAll(/^\s*import\s+([\w.]+)\s*;/gm)) {
        let name = match[1];
        while (name && !ids.has(name)) name = name.slice(0, name.lastIndexOf('.'));
        if (name && name !== id) imports.add(name);
      }
    } else {
      for (const match of text.matchAll(/\b(?:from\s+|import\s*)['"](\.[^'"]+)['"]/g)) {
        const target = posix.normalize(posix.join(posix.dirname(path), match[1]));
        if (ids.has(target) && target !== id) imports.add(target);
      }
    }
    return {path, id, imports: [...imports].sort()};
  });
}
