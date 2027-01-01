import assert from 'node:assert/strict';
import test from 'node:test';

import { catalogRepositoryId, readRegistryDocument, registryCatalog } from '../registry.js';

const source = { name: 'Team Tools', repository: 'https://github.com/acme/tools' };
const registry = (sources) => ({ catalog_version: 1, sources });

test('registry preserves exact Custom identifiers and applies Basic defaults', () => {
  const custom = {
    name: 'Other Tools',
    repository: 'https://github.com/acme/other',
    mode: 'custom',
    entries: [
      { kind: 'skill', id: 'my-skill', path: 'addons/review/' },
      { kind: 'instruction', path: 'policies/summary.md' },
    ],
  };
  assert.deepEqual(readRegistryDocument(registry([source, custom])), [
    { ...source, mode: 'basic', entries: [] },
    { ...custom, entries: [{ ...custom.entries[0], path: 'addons/review' }, custom.entries[1]] },
  ]);
  assert.equal(catalogRepositoryId('https://github.com/acme/tools.git/'), 'acme/tools');
});

test('registry rejects unknown schemas, fields and duplicate catalog identities', () => {
  assert.throws(() => readRegistryDocument({ sources: [] }), /catalog_version/);
  assert.throws(() => readRegistryDocument(registry([source, { ...source, name: 'toolbox' }])), /Duplicate catalog/);
  assert.throws(
    () =>
      readRegistryDocument(
        registry([source, { ...source, name: source.name.toLowerCase(), repository: 'https://github.com/acme/other' }]),
      ),
    /Duplicate catalog/,
  );
  for (const invalid of [
    null,
    { ...source, extra: true },
    { ...source, name: ' catalogSources ' },
    { ...source, name: 7 },
    { ...source, name: 'team/tools' },
  ]) {
    assert.throws(() => registryCatalog(invalid), /Invalid catalog/);
  }
  for (const invalid of [
    'not-a-url',
    'https://github.com/acme',
    'http://github.com/acme/tools',
    'https://acme@github.com/acme/tools',
    'https://github.com/acme/tools?x',
  ]) {
    assert.throws(() => catalogRepositoryId(invalid), /HTTPS GitHub/);
  }
});

test('registry rejects unsafe, ambiguous, or inapplicable discovery mappings', () => {
  const mapping = { kind: 'skill', path: 'helpers/one', id: 'helper' };
  assert.throws(() => registryCatalog({ ...source, entries: [mapping] }), /mode/);
  assert.throws(() => registryCatalog({ ...source, mode: 'custom' }), /mode/);
  for (const invalid of [
    { ...mapping, kind: 'plugin' },
    { ...mapping, path: '../one' },
    { ...mapping, id: 'Other' },
    { ...mapping, mode: 'custom' },
  ]) {
    assert.throws(() => registryCatalog({ ...source, mode: 'custom', entries: [invalid] }), /mapping/);
  }
  assert.throws(
    () => registryCatalog({ ...source, mode: 'custom', entries: [mapping, { ...mapping, path: 'helpers/two' }] }),
    /Duplicate catalog mapping/,
  );
});

test('two saved repositories that only differ by case still read, so that one can be removed', () => {
  const sources = ['acme/tools', 'Acme/Tools'].map((id, index) => ({
    name: `T${index}`,
    repository: `https://github.com/${id}`,
  }));
  assert.equal(readRegistryDocument({ catalog_version: 1, sources }).length, 2);
});
