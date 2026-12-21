import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { parse } from '@typescript-eslint/typescript-estree';

import { checkComplexity, functionMetrics } from '../check-package-complexity.mjs';

function metrics(source) {
  return functionMetrics(parse(source, { loc: true }));
}

test('complexity gate accepts functions at both configured limits', () => {
  assert.deepEqual(metrics('function accepted(a,b,c,d,e,f,g){ if(a) b(); if(c) d(); if(e) f(); }'), []);
  assert.deepEqual(metrics('function nested(a){ if(a){ while(a){ run(); } } }'), []);
});

test('complexity gate rejects complexity above eight and nesting above two', () => {
  assert.ok(
    metrics(
      'function tooComplex(a,b,c,d,e,f,g,h){ if(a){} if(b){} if(c){} if(d){} if(e){} if(f){} if(g){} if(h){} }',
    ).some((item) => item.includes('complexity 9')),
  );
  assert.ok(
    metrics('function tooDeep(a){ if(a){ while(a){ for(;;){ run(); } } } }').some((item) =>
      item.includes('nesting depth 3'),
    ),
  );
});
test('complexity gate ignores colocated tests but continues checking production files', async () => {
  const base = await mkdtemp(join(tmpdir(), 'kitia-complexity-'));
  const excessiveNesting = 'function tooDeep(){ if(a){ if(b){ if(c){} } } }';
  try {
    const testDirectory = join(base, 'domain/src/capability/__tests__');
    const sourceDirectory = join(base, 'domain/src/capability');
    await mkdir(testDirectory, { recursive: true });
    await writeFile(join(testDirectory, 'index.test.js'), excessiveNesting);
    await writeFile(join(sourceDirectory, 'index.js'), excessiveNesting);
    const violations = await checkComplexity(base);
    assert.equal(violations.length, 1);
    assert.ok(
      violations[0].endsWith(`${join('domain', 'src', 'capability', 'index.js')}: line 1: nesting depth 3 exceeds 2`),
    );
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
