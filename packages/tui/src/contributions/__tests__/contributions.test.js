import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';
import { promisify } from 'node:util';

import { render } from 'ink';

import { waitForOutput as waitForMatch } from '../../__tests__/wait-for-output.js';
import { createTuiContributionActions } from '../index.js';
import { renderTuiContributionReview, renderTuiContributionSelection } from '../screen.js';

const run = promisify(execFile);

// Paces key presses. What a step must show is awaited with `waitForMatch`, since a loaded run renders late.
async function waitForOutput() {
  await new Promise((resolve) => setTimeout(resolve, 30));
}

async function withGitIdentity(callback) {
  const keys = ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL'];
  const previous = keys.map((key) => process.env[key]);
  Object.assign(process.env, {
    GIT_AUTHOR_NAME: 'Kitia Test',
    GIT_AUTHOR_EMAIL: 'kitia-test@example.invalid',
    GIT_COMMITTER_NAME: 'Kitia Test',
    GIT_COMMITTER_EMAIL: 'kitia-test@example.invalid',
  });
  try {
    return await callback();
  } finally {
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    });
  }
}

test('standalone contribution keeps supplied fields framed and advances through review in keyboard order', async () => {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  let output = '';
  let stderrText = '';
  const ui = { output: () => output + stderrText };
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      output += chunk.toString();
      callback();
    },
  });
  stdout.columns = 140;
  stdout.rows = 50;
  stdout.isTTY = true;
  const stderr = new Writable({
    write(chunk, _encoding, callback) {
      stderrText += chunk.toString();
      callback();
    },
  });
  let instance;
  let reviewedRequest;
  const proposal = {
    title: 'feat(skill): add supplied-skill',
    body: 'Review the supplied skill.',
    review: { repository: 'acme/repo', baseBranch: 'main', base: 'abc123', files: [], findings: [] },
  };
  try {
    const actions = {
      review: async (request) => {
        reviewedRequest = request;
        return proposal;
      },
      preview() {},
      submit: async () => ({ submitted: false, reason: 'cancelled' }),
    };
    instance = render(
      renderTuiContributionSelection({
        actions,
        request: {
          kind: 'skill',
          mode: 'unmanaged',
          scope: 'project',
          id: 'supplied-skill',
          catalog: 'DemoTools',
          copy: '.skills/supplied-skill',
          target: 'skills/supplied-skill',
          destination: 'skills/supplied-skill',
        },
      }),
      { stdin, stdout, stderr, interactive: true, patchConsole: false, exitOnCtrlC: false },
    );
    await waitForMatch(ui, /1 \/ 3 Choose what to publish/);
    assert.match(output, /Contribute to a catalog/);
    assert.match(output, /╭/);
    assert.match(output, /› Kind:/);
    assert.match(output, /1 \/ 3 Choose what to publish/);
    for (const label of [
      'Kind',
      'Mode',
      'Scope',
      'Identifier',
      'Catalog',
      'Local source copy',
      'Project target',
      'Repository destination',
    ]) {
      assert.match(output, new RegExp(label));
    }
    assert.ok(output.indexOf('CANCEL') < output.indexOf('REVIEW FILES'));
    const focusRegexes = [
      /› Mode:/,
      /› Scope:/,
      /› Identifier:/,
      /› Catalog:/,
      /› Local source copy/,
      /› Project target:/,
      /› Repository destination:/,
      /› CANCEL/,
      /› REVIEW FILES/,
    ];
    for (const regex of focusRegexes) {
      const previousLength = output.length;
      stdin.write('\t');
      await waitForMatch({ output: () => output.slice(previousLength) }, regex);
    }
    stdin.write('\r');
    await waitForOutput();
    assert.ok(reviewedRequest, 'actions.review should have been called for the review transition');
    try {
      await waitForMatch(ui, /2 \/ 3 Review files/);
    } catch (error) {
      const tail = output.slice(-800);
      assert.fail(
        `Review header never appeared after actions.review.\nSTDERR (first 400 chars): ${stderrText.slice(0, 400)}\nOutput tail: ${tail}`,
      );
    }
    assert.equal(reviewedRequest.id, 'supplied-skill');
    assert.equal(reviewedRequest.catalog, 'DemoTools');
    assert.equal(reviewedRequest.copy, '.skills/supplied-skill');
    assert.ok(output.indexOf('Preview only') < output.indexOf('Submit pull request'));
  } finally {
    instance?.unmount();
  }
});

test('terminal review shows the scenario and exact file before preview/submit; P is read-only and S publishes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kitia-tui-proposal-'));
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  let output = '';
  const ui = { output: () => output };
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      output += chunk.toString();
      callback();
    },
  });
  stdout.columns = 140;
  stdout.rows = 50;
  stdout.isTTY = true;
  const stderr = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  let instance;
  try {
    const source = join(root, 'artifact');
    const working = join(root, 'working');
    const remote = join(root, 'target.git');
    await mkdir(source);
    await mkdir(working);
    await writeFile(join(source, 'SKILL.md'), '# Review\n');
    await run('git', ['init', '-b', 'main', working]);
    await run('git', ['-C', working, 'config', 'user.email', 'test@example.invalid']);
    await run('git', ['-C', working, 'config', 'user.name', 'Test']);
    await writeFile(join(working, 'README.md'), 'base\n');
    await run('git', ['-C', working, 'add', '.']);
    await run('git', ['-C', working, 'commit', '-m', 'base']);
    await run('git', ['clone', '--bare', working, remote]);
    const { stdout: commit } = await run('git', ['-C', working, 'rev-parse', 'HEAD']);
    const actions = createTuiContributionActions({
      runGithubCommand: async (args) => ({
        stdout: args[0] === 'pr' ? 'https://github.com/acme/repo/pull/42' : '',
        stderr: '',
      }),
      resolveRequest: async () => ({
        directory: source,
        repository: remote,
        repositoryName: 'acme/repo',
        baseBranch: 'main',
        base: commit.trim(),
      }),
    });
    let submissionPromise;
    const screenActions = {
      ...actions,
      submit: (...args) => {
        submissionPromise = actions.submit(...args);
        return submissionPromise;
      },
    };
    const proposal = await actions.review({ kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review' });
    instance = render(renderTuiContributionReview({ proposal, actions: screenActions }), {
      stdin,
      stdout,
      stderr,
      interactive: true,
      patchConsole: false,
      exitOnCtrlC: false,
    });
    await waitForMatch(ui, /feat\(skill\): add review/);
    stdin.write('t');
    await waitForOutput();
    stdin.write('\u0015');
    await waitForOutput();
    stdin.write('feat(skill): add reviewed');
    await waitForOutput();
    stdin.write('\r');
    await waitForMatch(ui, /feat\(skill\): add reviewed/);
    assert.match(output, /Pull request title/);
    stdin.write('b');
    await waitForOutput();
    stdin.write('Please review this artifact');
    await waitForOutput();
    stdin.write('\u001b');
    await waitForOutput();
    assert.match(output, /Pull request body/);
    assert.match(output, /Please review this artifact/);
    assert.match(output, /add: SKILL\.md/);
    assert.ok(output.indexOf('Pull request title') < output.indexOf('Pull request body'));
    assert.ok(output.indexOf('Pull request body') < output.indexOf('add: SKILL.md'));
    assert.ok(output.indexOf('add: SKILL.md') < output.indexOf('P Preview only'));
    assert.equal((await run('git', ['ls-remote', '--heads', remote])).stdout.includes('kitia/contribute-'), false);
    stdin.write('p');
    await waitForOutput();
    assert.match(output, /Preview only/);
    assert.equal((await run('git', ['ls-remote', '--heads', remote])).stdout.includes('kitia/contribute-'), false);
    await withGitIdentity(async () => {
      stdin.write('s');
      await waitForOutput();
      await submissionPromise;
      await waitForMatch(ui, /Pull request created/);
    });
    assert.match(output, /3 \/ 3 Publish contribution/);
    assert.equal((await run('git', ['ls-remote', '--heads', remote])).stdout.includes('kitia/contribute-'), true);
  } finally {
    instance?.unmount();
    await rm(root, { recursive: true, force: true });
  }
});
