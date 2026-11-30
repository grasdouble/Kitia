'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

test('reviewed terminal content cannot inject ANSI or control sequences', async () => {
  const { safeTerminalText } = await import('../features/contribution.mts');
  assert.equal(
    safeTerminalText('ordinary\ntext\tkept\u001b[31mhidden\u009b\r'),
    'ordinary\ntext\tkept\uFFFD[31mhidden\uFFFD\uFFFD',
  );
});
