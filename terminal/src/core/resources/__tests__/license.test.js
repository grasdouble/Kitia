'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { spdxExpression, matchesLicense } = require('../license.ts');
test('license parsing canonicalizes whitespace and filters SPDX identifiers', () => {
  assert.equal(spdxExpression(' MIT  OR Apache-2.0 '), 'MIT OR Apache-2.0');
  assert.equal(spdxExpression('not valid license'), undefined);
  assert.equal(matchesLicense({ license_spdx: 'MIT OR Apache-2.0' }, 'MIT'), true);
  assert.equal(matchesLicense({ license_status: 'unknown' }, 'unknown'), true);
});

test('custom SPDX references with exceptions can be indexed and filtered', () => {
  const reference = 'DocumentRef-upstream:LicenseRef-custom';
  const expression = `${reference} WITH GCC-exception-2.0`;
  const license_spdx = spdxExpression(expression);

  assert.equal(license_spdx, expression);
  assert.equal(matchesLicense({ license_spdx }, reference), true);
  assert.equal(matchesLicense({ license_spdx }, expression), true);
});
