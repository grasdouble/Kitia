import assert from 'node:assert/strict';
import test from 'node:test';

import { parse } from '@typescript-eslint/typescript-estree';

import { functionMetrics } from './check-package-complexity.mjs';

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
