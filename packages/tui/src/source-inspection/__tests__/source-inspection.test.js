import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { render } from 'ink';
import { createElement } from 'react';

import { SourcePreview } from '../index.js';
import { historyFailure } from '../preview.js';
import { RevisionChooser } from '../revisions.js';

function terminal() {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  let output = '';
  const stdout = new Writable({
    write(chunk, _encoding, callback) {
      output += chunk.toString();
      callback();
    },
  });
  stdout.columns = 140;
  stdout.rows = 50;
  stdout.isTTY = true;
  return {
    stdin,
    stdout,
    stderr: new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      },
    }),
    output: () => output,
  };
}

const files = [
  { path: 'plugins/team-flow/.claude-plugin/plugin.json', contents: '{ "name": "team-flow" }\n' },
  { path: 'plugins/team-flow/commands/go.md', contents: '# Go\n' },
];
const complete = { complete: true, analyzed: 2, discovered: 2, skipped: [], findings: [] };
const skill = { kind: 'skill', catalog: 'Fixture', id: 'review' };

async function openPreview(t, dialog, handlers = {}) {
  const io = terminal();
  const instance = render(createElement(SourcePreview, { dialog, onBack() {}, ...handlers }), {
    ...io,
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  t.after(() => instance.unmount());
  await instance.waitUntilRenderFlush();
  let mark = 0;
  return {
    screen: () => io.output().slice(mark),
    async press(input) {
      mark = io.output().length;
      io.stdin.write(input);
      await new Promise((resolve) => setTimeout(resolve, 60));
    },
  };
}

test('the preview of a plugin is rooted at its package, in its repository', async (t) => {
  const offer = { catalog: 'Fixture', repository: 'a/b', packagePath: 'plugins/team-flow' };
  const { screen } = await openPreview(t, {
    resource: { id: 'team-flow@team', name: 'team-flow', offers: [offer] },
    inspection: { resource: offer, ref: 'c0ffee', files, audit: complete },
  });
  assert.match(screen(), /SOURCE PREVIEW · Fixture \/ plugin:team-flow\n/);
  assert.match(screen(), /SOURCE TREE · a\/b\/plugins\/team-flow@c0ffee\//);
  assert.match(screen(), /├── \.claude-plugin\/ [\s\S]*│ › │ {3}└── plugin\.json [\s\S]*│ {3}└── commands\//);
  assert.match(screen(), /FILE \.claude-plugin\/plugin\.json/);
});

test('findings without a line, and an incomplete audit, say why', async (t) => {
  const { screen } = await openPreview(t, {
    resource: skill,
    inspection: {
      files: [{ path: 'skills/review/SKILL.md', contents: 'text' }],
      audit: {
        complete: false,
        analyzed: 1,
        discovered: 2,
        skipped: [{ path: 'logo.png', reason: 'is not valid UTF-8 text' }],
        findings: [{ code: 'script-or-executable', path: 'run.sh', reason: 'Package contains a script' }],
      },
    },
  });
  const report = screen().replace(/ *│[^\n]*\n[^\n]*?│ /g, ' ');
  assert.match(report, /Audit coverage: 1\/2 files analyzed; coverage incomplete\./);
  assert.match(report, /Skipped logo\.png: is not valid UTF-8 text\./);
  assert.match(report, /WARNING run\.sh \[script-or-executable\] Package contains a script/);
});

// Names that Windows does not allow in a file, but a repository can hold.
test('a file cannot style its line of the audit report nor add a link to it', async (t) => {
  const path = 'a\x1b]8;;mailto:other\x07b\x1b[8mc.bin';
  const audit = { ...complete, complete: false, skipped: [{ path, reason: 'is not valid UTF-8 text' }] };
  const { screen } = await openPreview(t, { resource: skill, inspection: { files, audit } });
  assert.match(screen(), /Skipped a/);
  assert.doesNotMatch(screen(), /\x1b\]8;;mailto|\x1b\[8m/);
});

test('a preview waits and fails over the page, and names the resource or the reason', async (t) => {
  const waiting = await openPreview(t, { resource: skill, loading: true });
  assert.match(waiting.screen(), /─ LOADING ─[\s\S]*Previewing skill:review\.\.\./);
  const failed = await openPreview(t, { resource: skill, error: new Error('fatal: no host\nretry later') });
  assert.match(failed.screen(), /─ PREVIEW FAILED ─/);
  assert.match(failed.screen(), /Kitia could not complete this action\.[\s\S]*fatal: no host[\s\S]*retry later/);
  assert.match(failed.screen(), /ENTER \/ ESC CLOSE/);
  const audit = { complete: false, findings: [{ code: 'unverifiable-source' }] };
  const empty = await openPreview(t, { resource: skill, inspection: { files: [], audit } });
  assert.match(empty.screen(), /─ PREVIEW FAILED ─[\s\S]*Kitia cannot verify the pinned source\./);
});

test('TUI revision chooser arrows wrap around the commits', async () => {
  const picked = [];
  const io = terminal();
  const instance = render(
    createElement(RevisionChooser, {
      resource: { catalog: 'Fixture', kind: 'skill', id: 'review' },
      revisions: ['first', 'second', 'third'].map((ref) => ({ ref, date: '2026-01-02', message: ref })),
      onSelect: (ref) => picked.push(ref),
    }),
    { ...io, interactive: true, patchConsole: false, exitOnCtrlC: false },
  );
  try {
    await instance.waitUntilRenderFlush();
    for (const input of ['\x1b[A', '\r', '\x1b[B', '\r']) {
      io.stdin.write(input);
      await instance.waitUntilRenderFlush();
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    assert.deepEqual(picked, ['third', 'first']);
  } finally {
    instance.unmount();
  }
});

test('a failed preview of a pinned source names the file, its repository and its revision', async (t) => {
  const resource = { ...skill, path: 'skills/review', entry: 'SKILL.md', sourceRepository: 'a/b', ref: 'c0ffee' };
  const error = new Error('fatal: no host');
  const offered = await openPreview(t, { mode: 'source', resource, error });
  assert.match(
    offered.screen(),
    /Cannot retrieve pinned source file a\/b\/skills\/review\/SKILL\.md@c0ffee: fatal: no host/,
  );
  const installed = await openPreview(t, { mode: 'local', resource, error });
  assert.doesNotMatch(installed.screen(), /pinned source/);
});

test('the last line break of a file is not one more line in an offered skill, but it is elsewhere', async (t) => {
  const file = (path) => ({ path: `skills/review/${path}`, contents: 'one\ntwo\n' });
  const inspection = { files: [file('SKILL.md')], audit: complete };
  const offered = await openPreview(t, { resource: skill, inspection });
  assert.match(offered.screen(), /2 │ two/);
  assert.doesNotMatch(offered.screen(), /3 │/);
  const companion = await openPreview(t, { resource: skill, inspection: { ...inspection, files: [file('notes.md')] } });
  assert.match(companion.screen(), /2 │ two/);
  assert.doesNotMatch(companion.screen(), /3 │/);
  const agent = await openPreview(t, { resource: { ...skill, kind: 'agent' }, inspection });
  assert.match(agent.screen(), /3 │/);
  const installed = await openPreview(t, { resource: skill, inspection: { ...inspection, scope: 'user' } });
  assert.match(installed.screen(), /3 │/);
});

test('commits that cannot be listed name the source of an installed copy too', () => {
  const copy = { kind: 'skill', id: 'tidy', sourceRepository: 'acme/kit', sourcePath: 'skills/tidy' };
  const error = new Error('offline');
  assert.equal(
    historyFailure(copy, error),
    'Cannot list GitHub commit history for acme/kit/skills/tidy/SKILL.md: offline',
  );
  assert.equal(historyFailure({ kind: 'skill', id: 'tidy' }, error), 'offline');
});
