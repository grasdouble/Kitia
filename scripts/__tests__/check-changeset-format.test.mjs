import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { validateChangesetContent, validateChangesetDirectory } from '../check-changeset-format.mjs';

const frontmatter = '---\n"@grasdouble/kitia": minor\n---\n\n';

test('accepts a summary with grouped user-facing and technical details', () => {
  assert.deepEqual(
    validateChangesetContent(
      `${frontmatter}Improve catalog search\n  - **User-Facing**\n    - Match tags and license data.\n  - **Technical**\n    - Preserve source provenance.\n`,
    ),
    [],
  );
});

test('accepts a Changeset with only user-facing details', () => {
  assert.deepEqual(
    validateChangesetContent(
      `${frontmatter}Improve catalog search\n  - **User-Facing**\n    - Match tags and license data.\n`,
    ),
    [],
  );
});

test('accepts empty no-bump frontmatter as adjacent delimiters, blank lines, or an empty mapping', () => {
  for (const newline of ['\n', '\r\n']) {
    for (const yaml of ['', newline, ` \t${newline}`, `{}${newline}`]) {
      for (const body of ['', `${newline}${newline}Explain a repository-only change.${newline}`]) {
        assert.deepEqual(validateChangesetContent(`---${newline}${yaml}---${body}`), []);
      }
    }
  }
});

test('rejects unterminated frontmatter and delimiters outside their own lines', () => {
  for (const content of ['---\n', '---\n---invalid\n', '---\n"@grasdouble/kitia": minor---\n', 'Summary\n---\n---\n']) {
    assert.match(validateChangesetContent(content)[0], /frontmatter/);
  }
});

test('rejects ungrouped details, empty groups, and user-facing groups after technical', () => {
  assert.match(
    validateChangesetContent(`${frontmatter}Summary\n    - Detail.`)[0],
    /inside a User-Facing or Technical group/,
  );
  assert.match(
    validateChangesetContent(`${frontmatter}Summary\n  - **User-Facing**\n  - **Technical**\n    - Detail.`)[0],
    /User-Facing group must contain at least one detail/,
  );
  assert.match(
    validateChangesetContent(
      `${frontmatter}Summary\n  - **Technical**\n    - Detail.\n  - **User-Facing**\n    - Detail.\n`,
    )[0],
    /User-Facing group must come before Technical/,
  );
});

test('rejects missing grouped details', () => {
  assert.match(validateChangesetContent(`${frontmatter}Summary`)[0], /add grouped details/);
});

test('rejects missing YAML frontmatter', () => {
  assert.match(validateChangesetContent('Summary\n  - Detail.')[0], /frontmatter/);
});

const body = '\nSummary\n  - **User-Facing**\n    - Detail.\n';

function checkInWorkspace(t, changesets) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kitia-changesets-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = {
    'pnpm-workspace.yaml': 'packages:\n  - site\n  - "libs/*"\n\nhoist: false\n',
    'package.json': '{ "name": "sample-root", "private": true }',
    'site/package.json': '{ "name": "@sample/site", "private": true }',
    'libs/core/package.json': '{ "name": "@sample/core", "private": true }',
    'libs/app/package.json': '{ "name": "@sample/app", "version": "1.0.0" }',
  };
  for (const [name, content] of Object.entries(changesets)) files[`.changeset/${name}`] = content;
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), content);
  }
  return validateChangesetDirectory(path.join(root, '.changeset'));
}

test('rejects a Changeset that names only private workspace packages', (t) => {
  for (const yaml of [
    "'@sample/site': patch",
    '"@sample/core": minor',
    'sample-root: patch',
    '{ "@sample/site": patch }',
    "'@sample/site': patch\n'@sample/core': patch",
  ]) {
    const errors = checkInWorkspace(t, { 'private.md': `---\n${yaml}\n---\n${body}` });
    assert.ok(errors.length > 0, yaml);
    for (const error of errors) {
      assert.match(error, /^private\.md: (@sample\/site|@sample\/core|sample-root) is private.*changeset add --empty/);
    }
  }
});

test('rejects a Changeset that mixes public and private packages, which `changeset version` refuses', (t) => {
  const errors = checkInWorkspace(t, { 'mixed.md': `---\n'@sample/app': patch\n'@sample/site': patch\n---\n${body}` });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^mixed\.md: @sample\/site is private/);
});

test('accepts Changesets that name a public package or no package', (t) => {
  assert.deepEqual(
    checkInWorkspace(t, {
      'public.md': `---\n'@sample/app': patch\n---\n${body}`,
      'empty.md': '---\n---\n\nRedesign the site.\n',
    }),
    [],
  );
});

test('reads the privacy of the packages of this repository', (t) => {
  const repository = path.resolve(import.meta.dirname, '../..');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'kitia-changesets-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, 'public.md'), `---\n"@grasdouble/kitia": patch\n---\n${body}`);
  assert.deepEqual(validateChangesetDirectory(directory, repository), []);
  fs.writeFileSync(path.join(directory, 'web.md'), `---\n"@grasdouble/kitia-web": patch\n---\n${body}`);
  assert.match(
    validateChangesetDirectory(directory, repository).join('\n'),
    /^web\.md: @grasdouble\/kitia-web is private/,
  );
});
