import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { JSDOM } from 'jsdom';
import { act } from 'react';

import { createWebContributionActions } from '../index.js';
import { renderWebContributionReview } from '../screen.js';

const run = promisify(execFile);

async function startRouteFixture(source, remote, base, submissionLog) {
  const fixture = fileURLToPath(
    new URL('../../../server/contributions/__tests__/contributions.fixture.js', import.meta.url),
  );
  const child = spawn(process.execPath, [fixture, source, remote, base, submissionLog], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Kitia Test',
      GIT_AUTHOR_EMAIL: 'kitia-test@example.invalid',
      GIT_COMMITTER_NAME: 'Kitia Test',
      GIT_COMMITTER_EMAIL: 'kitia-test@example.invalid',
    },
  });
  const baseUrl = await new Promise((resolve, reject) => {
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
      const match = /READY (\d+)/.exec(output);
      if (match) resolve(`http://127.0.0.1:${match[1]}`);
    });
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`Contribution route fixture exited early (${code}): ${output}`)));
  });
  return { baseUrl, child };
}

async function stopRouteFixture(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  await exited;
}

test('browser review shows exact scenario/files before editable PR actions and submits only after confirmation', async () => {
  const rootDir = await mkdtemp(join(tmpdir(), 'kitia-web-ui-'));
  const dom = new JSDOM('<div id="root"></div>');
  const previous = [globalThis.window, globalThis.document, globalThis.IS_REACT_ACT_ENVIRONMENT];
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  let routeFixture;
  try {
    const source = join(rootDir, 'artifact');
    const working = join(rootDir, 'working');
    const remote = join(rootDir, 'target.git');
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
    const { stdout } = await run('git', ['-C', working, 'rev-parse', 'HEAD']);
    const submissionLog = join(rootDir, 'gh-args.log');
    routeFixture = await startRouteFixture(source, remote, stdout.trim(), submissionLog);
    const actions = createWebContributionActions((url, options) => fetch(new URL(url, routeFixture.baseUrl), options));
    let submissionPromise;
    const screenActions = {
      ...actions,
      submit: (...args) => {
        submissionPromise = actions.submit(...args);
        return submissionPromise;
      },
    };
    const proposal = await actions.review({ kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review' });
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.window.document.querySelector('#root'));
    await act(async () =>
      root.render(
        renderWebContributionReview({
          proposal,
          actions: screenActions,
        }),
      ),
    );
    const body = dom.window.document.body;
    assert.equal(body.querySelector('input').value, 'feat(skill): add review');
    assert.match(body.textContent, /add: SKILL\.md/);
    assert.ok(body.textContent.indexOf('Pull request title') < body.textContent.indexOf('Pull request body'));
    assert.ok(body.textContent.indexOf('Pull request body') < body.textContent.indexOf('add: SKILL.md'));
    assert.ok(body.textContent.indexOf('add: SKILL.md') < body.textContent.indexOf('Preview only'));
    assert.ok(body.textContent.indexOf('Preview only') < body.textContent.indexOf('Submit pull request'));
    const title = body.querySelector('input');
    const titleSetter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
    const bodyField = body.querySelector('textarea');
    const bodySetter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value').set;
    await act(async () => {
      titleSetter.call(title, 'feat(skill): add reviewed');
      title.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      bodySetter.call(bodyField, 'Please review this artifact');
      bodyField.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    assert.equal(title.value, 'feat(skill): add reviewed');
    assert.equal(bodyField.value, 'Please review this artifact');
    await act(async () => body.querySelector('button').click());
    assert.match(body.textContent, /Preview only · no remote changes/);
    assert.equal((await run('git', ['ls-remote', '--heads', remote])).stdout.includes('kitia/contribute-'), false);
    await act(async () => {
      body.querySelectorAll('button')[1].click();
      await submissionPromise;
    });
    assert.match(body.textContent, /Pull request created: https:\/\/github.com\/acme\/repo\/pull\/42/);
    const logged = await (await import('node:fs/promises')).readFile(submissionLog, 'utf8');
    assert.equal(logged.includes('--title feat(skill): add reviewed'), true);
    assert.equal(logged.includes('--body Please review this artifact'), true);
    assert.match((await run('git', ['ls-remote', '--heads', remote])).stdout, /kitia\/contribute-/);
  } finally {
    if (root) await act(async () => root.unmount());
    if (routeFixture) await stopRouteFixture(routeFixture.child);
    if (previous[0] === undefined) delete globalThis.window;
    else globalThis.window = previous[0];
    if (previous[1] === undefined) delete globalThis.document;
    else globalThis.document = previous[1];
    if (previous[2] === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = previous[2];
    dom.window.close();
    await rm(rootDir, { recursive: true, force: true });
  }
});
