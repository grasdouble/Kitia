import assert from 'node:assert/strict';
import test from 'node:test';

import { highlightSource } from '../highlight.js';

function roleOf(lines, text) {
  return lines.flat().find((span) => span.text.includes(text))?.role;
}

test('highlighting keeps the text of every line', () => {
  const lines = ['# Title', '', 'Some **bold** `code`', '', '```js', 'const a = `x', 'y`;', '', '```', '~~~', 'open'];
  assert.deepEqual(
    highlightSource('SKILL.md', lines).map((spans) => spans.map(({ text }) => text).join('')),
    lines,
  );
});

test('Markdown marks headings, emphasis, code and links, and reads fenced code in its language', () => {
  const lines = highlightSource('SKILL.md', [
    '# Title',
    'a **bold** word, `code`, [text](https://example.com)',
    '2 * 3 * 4',
    '```ts',
    'const answer = 42;',
    '```',
  ]);
  assert.equal(roleOf(lines, 'Title'), 'heading');
  assert.equal(roleOf(lines, 'bold'), 'emphasis');
  assert.equal(roleOf(lines, 'code'), 'code');
  assert.equal(roleOf(lines, 'https'), 'link');
  assert.notEqual(roleOf(lines, ' 3 '), 'emphasis');
  assert.equal(roleOf(lines, 'const'), 'keyword');
  assert.equal(roleOf(lines, '42'), 'number');
});

test('a language comes from the file name, and an unknown one stays plain', () => {
  assert.equal(roleOf(highlightSource('scripts/run.sh', ['echo "hi" # note']), '# note'), 'comment');
  assert.equal(roleOf(highlightSource('.zshrc', ['echo "hi"']), '"hi"'), 'string');
  assert.deepEqual(highlightSource('LICENSE', ['const a', '']), [[{ text: 'const a' }], []]);
});
