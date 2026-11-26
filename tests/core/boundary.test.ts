import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const importPath = /(?:from\s+|import\s*\(\s*|import\s+|require\s*\(\s*)['"]([^'"]+)['"]/g;
const CORE = resolve('src/core');

/** Imports of `src` (a file at `file`) that leave src/core: relative paths outside it, absolute/src paths, or anything naming stardew. */
function offendingImports(file: string, src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(importPath)) {
    const spec = m[1];
    if (/stardew/.test(spec)) { out.push(spec); continue; }
    if (spec.startsWith('/') || spec.startsWith('src/')) { out.push(spec); continue; }
    if (spec.startsWith('.')) {
      const rel = relative(CORE, resolve(dirname(file), spec));
      if (rel.startsWith('..') || isAbsolute(rel)) out.push(spec);
    }
  }
  return out;
}

describe('module boundary', () => {
  it('src/core never imports from outside src/core (no stardew, no ui, no pwa)', () => {
    const files = walk('src/core').filter((f) => /\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    const offenders: string[] = [];
    for (const f of files) for (const spec of offendingImports(resolve(f), readFileSync(f, 'utf8'))) offenders.push(`${f}: ${spec}`);
    expect(offenders).toEqual([]);
  });

  it('the check itself catches escapes and allows imports within core and packages', () => {
    const f = resolve('src/core/input/x.ts');
    expect(offendingImports(f, `import { a } from '../../ui/store';\nimport b from '../../stardew/x';\nimport c from '../../pwa/register';`))
      .toEqual(['../../ui/store', '../../stardew/x', '../../pwa/register']);
    expect(offendingImports(f, `import { a } from '../grid/camera';\nimport { b } from './stroke';\nimport React from 'react';`)).toEqual([]);
  });
});
