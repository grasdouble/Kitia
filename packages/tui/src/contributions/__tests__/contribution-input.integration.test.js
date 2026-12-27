import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { Box, render } from 'ink';
import { createElement as h } from 'react';

import { waitForOutput } from '../../__tests__/wait-for-output.js';
import { createTerminalPointer, PointerProvider } from '../../dashboard/pointer.js';
import { renderTuiContributionReview, renderTuiContributionSelection } from '../screen.js';

const escapes = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
const proposal = {
  title: 'feat(skill): add tidy',
  body: 'Adds tidy.',
  review: { repository: 'acme/repo', baseBranch: 'main', base: 'abc123', files: [], findings: [] },
};

function mount(t, page) {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  const chunks = [];
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString().replace(escapes, ''));
      callback();
    },
  });
  Object.assign(stdout, { columns: 140, rows: 50, isTTY: true });
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const root = { current: null };
  const pointer = createTerminalPointer(stdin, stdout, root);
  const instance = render(
    h(PointerProvider, { value: pointer.regions }, h(Box, { ref: root, flexDirection: 'column' }, page)),
    { stdin: pointer.input, stdout, stderr, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  t.after(() => {
    instance.unmount();
    pointer.close();
  });
  const frame = () => chunks.findLast((chunk) => chunk.includes('\n')) ?? '';
  return {
    frame,
    // Straight to Ink, which hands over everything in one write before the screen renders again.
    burst: (input) => pointer.input.write(input),
    async press(...keys) {
      for (const key of keys) {
        stdin.write(key);
        // Long enough for a lone Escape.
        await delay(100);
      }
    },
    see: (pattern) => waitForOutput({ output: frame }, pattern),
    click(label) {
      const lines = frame().split('\n');
      const y = lines.findIndex((line) => line.includes(label));
      assert.notEqual(y, -1, `"${label}" is not on screen:\n${frame()}`);
      const at = `${lines[y].indexOf(label) + 1};${y + 1}`;
      stdin.write(`\x1b[<0;${at}M\x1b[<0;${at}m`);
    },
  };
}

// Each submission stays pending until the test settles it.
function deferredSubmissions() {
  const calls = [];
  const submit = (submitted, confirmed) => {
    const call = Promise.withResolvers();
    calls.push({ ...call, title: submitted.title, confirmed });
    return call.promise;
  };
  return { calls, submit };
}

function mountReview(t) {
  const { calls, submit } = deferredSubmissions();
  const events = [];
  const actions = { submit, preview: () => events.push('preview') };
  const screen = mount(t, renderTuiContributionReview({ proposal, actions, onBack: () => events.push('back') }));
  return { ...screen, calls, events };
}

test('the contribution form acts on a click on REVIEW FILES or CANCEL without keyboard focus', async (t) => {
  const events = [];
  const actions = {
    review: async (request) => {
      events.push(`review ${request.id}`);
      throw new Error('unavailable');
    },
  };
  const request = { kind: 'skill', id: 'tidy' };
  const form = mount(t, renderTuiContributionSelection({ actions, request, onBack: () => events.push('cancel') }));
  await form.see(/› Kind: skill/);
  form.click('REVIEW FILES');
  await form.see(/Contribution review failed: unavailable/);
  assert.deepEqual(events, ['review tidy']);
  form.click('CANCEL');
  await delay(100);
  assert.deepEqual(events, ['review tidy', 'cancel']);
});

test('a pending contribution ignores every key, so that it is submitted once', async (t) => {
  const review = mountReview(t);
  await review.see(/2 \/ 3 Review files/);
  // The ignored Backspace separates two S presses, which Ink would otherwise read as one text.
  review.burst('s\x7fs');
  await review.see(/Submitting pull request…/);
  assert.equal(review.calls.length, 1);

  await review.press('s', 't', '\r', 's', 'b', '\x1b', 's', 'p', 's', '\x1b');
  assert.equal(review.calls.length, 1);
  assert.deepEqual(review.events, []);
  assert.match(review.frame(), /Submitting pull request…/);
  assert.match(review.frame(), /feat\(skill\): add tidy/);

  const [{ resolve, title, confirmed }] = review.calls;
  assert.deepEqual([title, confirmed], [proposal.title, true]);
  resolve({ submitted: true, pullRequest: { url: 'https://github.com/acme/repo/pull/7' } });
  await review.see(/Pull request created: https:\/\/github\.com\/acme\/repo\/pull\/7/);
  await review.press('s', 't', '\r', 's');
  assert.equal(review.calls.length, 1);
  await review.press('\x1b');
  assert.deepEqual(review.events, ['back']);
});

test('a contribution that failed or was not submitted can be edited and submitted again', async (t) => {
  const review = mountReview(t);
  await review.see(/2 \/ 3 Review files/);
  await review.press('s');
  review.calls[0].reject(new Error('network down'));
  await review.see(/Contribution failed: network down/);
  await review.press('s');
  assert.equal(review.calls.length, 2);
  review.calls[1].resolve({ submitted: false, reason: 'cancelled' });
  await review.see(/Not submitted: cancelled/);
  await review.press('s');
  assert.equal(review.calls.length, 3);
  review.calls[2].resolve({ submitted: false, reason: 'invalid-title' });
  await review.see(/Not submitted: invalid-title/);

  await review.press('t', 'fix(skill): tidy', '\r', 's');
  assert.equal(review.calls.length, 4);
  assert.equal(review.calls[3].title, 'fix(skill): tidy');
});
