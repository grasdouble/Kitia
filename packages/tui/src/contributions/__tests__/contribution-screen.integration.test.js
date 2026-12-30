import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import test from 'node:test';

import { Box, render } from 'ink';
import { createElement as h } from 'react';

import {
  altAnswers,
  click,
  down,
  enter,
  escape,
  ignoresAlt,
  lastFrame,
  paste,
  press,
  send,
  tab,
  type,
  waitFor,
} from '../../__tests__/dashboard-harness.js';
import { createTerminalPointer, PointerProvider } from '../../dashboard/pointer.js';
import { Frame } from '../../dashboard/primitives.js';
import { ContributionScreen } from '../screen.js';

const shiftTab = '\x1b[Z';
const copy = '.agents/skills/tidy/SKILL.md';
const unmanaged = { kind: 'skill', id: 'tidy', scope: 'user', mode: 'unmanaged' };
const installed = { ...unmanaged, mode: 'installed', catalog: 'Kit' };
const catalogs = [
  { name: 'Kit', repository: 'https://github.com/acme/kit' },
  { name: 'Other', repository: 'https://github.com/acme/other' },
];

function file(path, text, extra) {
  const digest = Buffer.from(text ?? path)
    .toString('hex')
    .padEnd(64, '0')
    .slice(0, 64);
  return { path: `skills/tidy/${path}`, change: 'add', text, size: 12, digest, ...extra };
}

const long = Array.from({ length: 60 }, (_value, index) => `line ${index + 1}`).join('\n');
const files = [
  file('SKILL.md', '# Tidy\n'),
  file('refs/notes.md', long),
  file('run.sh', 'run\n', { executable: true }),
];

// Reviews the files of `world`, which a test can change like a user changes the disk.
function fakeActions(world) {
  const calls = { directories: [], reviews: [], submissions: [] };
  return {
    calls,
    async options() {
      await world.pending;
      return { catalogs, copies: [copy], ...world.options };
    },
    async directories(catalog) {
      calls.directories.push(catalog);
      return catalog === 'Kit' ? ['skills'] : ['extra', 'skills'];
    },
    async review(request, options) {
      calls.reviews.push({ request, options });
      const omitted = new Set((request.exclude ?? []).map((path) => `skills/tidy/${path}`));
      const kept = world.files.filter(({ path }) => !omitted.has(path));
      const review = {
        repository: 'https://github.com/acme/kit.git',
        repositoryName: 'acme/kit',
        baseBranch: 'main',
        base: 'a'.repeat(40),
        visibility: 'public',
        repositoryPath: 'skills/tidy',
        files: kept.map(({ secret, ...entry }) => ({ ...entry, text: secret ? null : entry.text })),
        findings: kept.filter(({ secret }) => secret).map(({ path }) => ({ code: 'secret', path, blocking: true })),
      };
      return { request, review, title: 'feat(skill): add tidy', body: 'Adds tidy.' };
    },
    describe: async () => ({ patches: new Map(world.patches), excluded: ['node_modules'] }),
    submit: (...args) => {
      const { promise, ...settlers } = Promise.withResolvers();
      calls.submissions.push({ args, ...settlers });
      return promise;
    },
  };
}

function mount(t, { request = unmanaged, ...changes } = {}) {
  const world = { files, ...changes };
  const actions = fakeActions(world);
  const stdin = new PassThrough();
  Object.assign(stdin, { isTTY: true, setRawMode: () => {} });
  const chunks = [];
  const output = (write) => new Writable({ write: (chunk, _encoding, done) => done(void write(chunk.toString())) });
  const stdout = Object.assign(
    output((text) => chunks.push(text)),
    { columns: 160, rows: 50, isTTY: true },
  );
  const io = { stdin, stdout, chunks, world, calls: actions.calls, left: 0 };
  const root = { current: null };
  const pointer = createTerminalPointer(stdin, stdout, root);
  // Like the dashboard, each render gives another function to leave with.
  const tree = () => {
    const page = h(ContributionScreen, { actions, request, onBack: () => (io.left += 1) });
    return h(
      PointerProvider,
      { value: pointer.regions },
      h(Box, { ref: root, flexDirection: 'column' }, h(Frame, {}, page)),
    );
  };
  const instance = render(tree(), {
    stdin: pointer.input,
    stdout,
    stderr: output(() => {}),
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  io.rerender = () => instance.rerender(tree());
  t.after(() => {
    instance.unmount();
    pointer.close();
  });
  return io;
}

async function openReview(t, options) {
  const io = mount(t, options);
  await waitFor(io, /│ REVIEW FILES │/);
  await send(io, shiftTab);
  await send(io, enter);
  await waitFor(io, /2 \/ 3 +Review your proposal/);
  return io;
}

const shows = (io, ...texts) => {
  for (const text of texts) assert.ok(lastFrame(io).includes(text), `${text}\n${lastFrame(io)}`);
};

test('the choices are lists of what exists, and another catalog reads its own directories', async (t) => {
  const io = mount(t);
  await waitFor(io, /│ REVIEW FILES │/);
  shows(io, 'CONTRIBUTE TO A CATALOG', 'USER · skill · tidy', 'Kit ▾', `${copy} ▾`, 'skills ▾');
  const before = lastFrame(io);
  await type(io, 'xyz');
  assert.equal(lastFrame(io), before);
  await send(io, enter);
  shows(io, '› Kit · https://github.com/acme/kit', '  Other · https://github.com/acme/other');
  await send(io, escape);
  assert.equal(io.left, 0);
  await send(io, enter);
  await send(io, down);
  await send(io, enter);
  await waitFor(io, /Select a directory ▾/);
  assert.deepEqual(io.calls.directories, ['Kit', 'Other']);
  assert.doesNotMatch(lastFrame(io), /REVIEW FILES/);
  await click(io, 'Select a directory');
  await click(io, '  skills');
  shows(io, 'skills ▾', '│ REVIEW FILES │');
  await send(io, escape);
  assert.equal(io.left, 1);
});

test('what is missing is explained, and R reads the options again', async (t) => {
  const io = mount(t, { options: { catalogs: [], copies: [] } });
  await waitFor(io, /No contribution catalog is available\./);
  shows(io, 'No catalog configured', 'No local copy available', 'No supported directory');
  assert.doesNotMatch(lastFrame(io), /REVIEW FILES/);
  io.world.options = {};
  await send(io, 'r');
  await waitFor(io, /│ REVIEW FILES │/);
});

test('files are read, found and left out, and the entry of a new skill stays', async (t) => {
  const io = await openReview(t);
  assert.deepEqual(io.calls.reviews[0].request.destination, 'skills');
  shows(io, '1 / 3 files · public repository', '› ✓     └── notes.md', 'File preview · 1–', ' 1 │ line 1');
  await send(io, ']');
  assert.doesNotMatch(lastFrame(io), / 1 │ line 1 /);
  await send(io, '/');
  await type(io, 'run');
  shows(io, 'Find a file · 1 match');
  await send(io, enter);
  shows(io, 'From .agents/skills/tidy/run.sh · 12 bytes · executable');
  await send(io, ' ');
  shows(io, '○ skills/tidy/run.sh', '│ INCLUDE FILE │');
  await send(io, 'x');
  shows(
    io,
    '2 excluded files',
    '› [Manual] .agents/skills/tidy/run.sh',
    '[Automatic] .agents/skills/tidy/node_modules',
  );
  await send(io, down);
  shows(io, 'Automatic exclusions cannot be restored here.');
  await send(io, 'f');
  await click(io, 'SKILL.md');
  assert.doesNotMatch(lastFrame(io), /EXCLUDE FILE/);
  await send(io, 's');
  await waitFor(io, /CREATE PULL REQUEST/);
  assert.deepEqual(io.calls.reviews[1].request.exclude, ['run.sh']);
  shows(io, '2 files will be sent to GitHub.');
  assert.deepEqual(io.calls.submissions, []);
});

test('a text is pasted into the title and the description, and presses no key of the review', async (t) => {
  const io = await openReview(t);
  await send(io, 't');
  await paste(io, '\x7f skill\n');
  shows(io, 'feat(skill): add tidy skill▏');
  await send(io, tab);
  await paste(io, '\nOne\ts\r\nTwo');
  shows(io, 'Adds tidy.', 'Two▏');
  await send(io, escape);
  assert.equal(io.calls.submissions.length, 0);
});

test('the title and the description are edited in place', async (t) => {
  const io = await openReview(t);
  await send(io, 't');
  shows(io, 'feat(skill): add tidy▏', 'Tab / Esc: finish editing');
  await send(io, '\x7f');
  await type(io, 'er');
  await send(io, tab);
  await type(io, ' Now');
  await send(io, enter);
  await type(io, 'tidier.');
  await send(io, escape);
  shows(io, 'feat(skill): add tider', 'Adds tidy. Now', 'tidier.');
  await send(io, 's');
  await waitFor(io, /CREATE PULL REQUEST/);
  await send(io, enter);
  const [{ args }] = io.calls.submissions;
  assert.deepEqual([args[0].title, args[0].body, args[1]], ['feat(skill): add tider', 'Adds tidy. Now\ntidier.', true]);
});

test('a contribution is asked once more, sent once, and then only closes', async (t) => {
  const io = await openReview(t);
  await send(io, 's');
  await waitFor(io, /Confirm publication/);
  await send(io, escape);
  assert.doesNotMatch(lastFrame(io), /Confirm publication/);
  await send(io, 's');
  await waitFor(io, /Confirm publication/);
  assert.equal(io.calls.submissions.length, 0);
  await send(io, enter);
  await waitFor(io, /LOADING · Submitting contribution…/);
  for (const key of [enter, 's', escape, enter]) await send(io, key);
  assert.equal(io.calls.submissions.length, 1);
  assert.equal(io.left, 0);
  io.calls.submissions[0].resolve({ submitted: true, pullRequest: { url: 'https://github.com/acme/kit/pull/7' } });
  await waitFor(io, /PULL REQUEST CREATED/);
  shows(io, 'https://github.com/acme/kit/pull/7');
  await send(io, enter);
  assert.equal(io.left, 1);
});

test('files that changed since the review are shown again before the last question', async (t) => {
  const io = await openReview(t);
  io.world.files = files.with(0, file('SKILL.md', '# Changed\n'));
  await send(io, 's');
  await waitFor(io, /Files or destination changed\. Review the updated proposal before continuing\./);
  assert.doesNotMatch(lastFrame(io), /Confirm publication/);
  await send(io, 's');
  await waitFor(io, /Confirm publication/);
  await send(io, enter);
  io.calls.submissions[0].resolve({ submitted: false, reason: 'stale-review' });
  await waitFor(io, /The local source changed after review/);
  shows(io, 'Choose what to publish');
  await send(io, enter);
  await waitFor(io, /Review your proposal/);
});

test('two Enters received together send one contribution', async (t) => {
  const io = await openReview(t);
  await send(io, 's');
  await waitFor(io, /Confirm publication/);
  io.stdin.write(enter);
  io.stdin.write(enter);
  await waitFor(io, /LOADING · Submitting contribution…/);
  assert.equal(io.calls.submissions.length, 1);
});

test('a refused message is explained, and the edited one can be sent', async (t) => {
  const io = await openReview(t);
  const message = 'Use a Conventional Commit title (for example, feat(skill): add review).';
  await send(io, 's');
  await waitFor(io, /Confirm publication/);
  await send(io, enter);
  io.calls.submissions[0].resolve({ submitted: false, reason: 'invalid-title', message });
  await waitFor(io, /Use a Conventional Commit title/);
  await send(io, escape);
  await send(io, 't');
  await type(io, '!');
  await send(io, escape);
  await send(io, 's');
  await waitFor(io, /Confirm publication/);
  await send(io, enter);
  assert.equal(io.calls.submissions[1].args[0].title, 'feat(skill): add tidy!');
});

test('the buttons of the form take a click, and a review that fails is told there', async (t) => {
  const io = mount(t);
  await waitFor(io, /│ REVIEW FILES │/);
  io.world.files = undefined;
  await click(io, '│ REVIEW FILES │');
  await waitFor(io, /Cannot read properties/);
  shows(io, 'CONTRIBUTE TO A CATALOG', '│ REVIEW FILES │');
  io.world.files = files;
  await click(io, '│ REVIEW FILES │');
  await waitFor(io, /Review your proposal/);
  await send(io, escape);
  await click(io, '│ CANCEL │');
  assert.equal(io.left, 1);
});

test('a refused contribution can be sent again', async (t) => {
  const io = await openReview(t);
  await send(io, 's');
  await waitFor(io, /Confirm publication/);
  await send(io, enter);
  io.calls.submissions[0].reject(new Error('GitHub rejected the contribution request.'));
  await waitFor(io, /GitHub rejected the contribution request\./);
  shows(io, 'Confirm publication');
  await send(io, enter);
  assert.equal(io.calls.submissions.length, 2);
});

test('a file with a secret blocks the proposal until it is left out', async (t) => {
  const io = await openReview(t, { files: [...files, file('config.env', 'TOKEN', { secret: true })] });
  assert.equal(io.calls.reviews[0].options.keepBlocked, true);
  shows(io, 'Publication blocked: 1 file(s) may contain secrets.', 'Content hidden: potential secret');
  assert.doesNotMatch(lastFrame(io), /CONTINUE|TOKEN/);
  await send(io, 's');
  assert.equal(io.calls.reviews.length, 1);
  await send(io, ' ');
  shows(io, '│ CONTINUE │');
  await send(io, 's');
  await waitFor(io, /Confirm publication/);
  assert.deepEqual(io.calls.reviews[1].request.exclude, ['config.env']);
});

test('the changes of an installed copy are shown as patches, with their recorded path', async (t) => {
  const changed = [
    file('SKILL.md', '# Tidy\n', { change: 'modify' }),
    file('old.md', undefined, { change: 'delete', size: 4 }),
  ];
  const io = await openReview(t, {
    request: installed,
    files: changed,
    patches: [
      ['skills/tidy/SKILL.md', '@@ -1 +1 @@\n-# Old\n+# Tidy\n'],
      ['skills/tidy/old.md', '@@ -1 +0,0 @@\n-Gone.\n'],
    ],
    options: { catalogs: catalogs.slice(0, 1), sourcePath: 'skills/tidy' },
  });
  shows(io, '− ├── old.md', '~ └── SKILL.md', '-Gone.', '│ EXCLUDE FILE │');
  assert.deepEqual(io.calls.directories, []);
  await press(io, tab);
  shows(io, 'Source path: skills/tidy');
  await send(io, 's');
  await waitFor(io, /2 file changes · 1 deletion/);
  shows(io, 'Source: skills/tidy');
});

test('a wait takes no key but Escape', async (t) => {
  const { promise, resolve } = Promise.withResolvers();
  const io = mount(t, { pending: promise });
  await waitFor(io, /Loading contribution options…/);
  await send(io, 'r');
  await send(io, enter);
  await send(io, escape);
  assert.equal(io.left, 1);
  resolve();
  await waitFor(io, /│ REVIEW FILES │/);
  assert.equal(io.calls.directories.length, 1);
});

test('a dashboard that draws again keeps the review, and Escape goes back one step', async (t) => {
  const io = await openReview(t);
  io.rerender();
  await send(io, down);
  shows(io, '2 / 3 Review your proposal');
  assert.equal(io.calls.reviews.length, 1);
  await send(io, escape);
  shows(io, '1 / 3 Choose what to publish');
  assert.equal(io.left, 0);
  io.rerender();
  await send(io, escape);
  assert.equal(io.left, 1);
});

test('the name of an excluded file cannot style the terminal nor add a link to it', async (t) => {
  const name = 'zz\x1b]8;;mailto:other\x07b\x1b[8mc';
  const io = await openReview(t, { files: [...files, file(name, 'x')] });
  await send(io, '/');
  await type(io, 'zz');
  await send(io, enter);
  await send(io, ' ');
  await send(io, 'x');
  shows(io, '2 excluded files', '› [Manual]');
  assert.doesNotMatch(io.chunks.join(''), /\x1b\]8;|\x1b\[8m/);
});

test('a key with Alt neither chooses, excludes nor publishes, and still edits a text as before', async (t) => {
  const io = mount(t);
  const ignores = (...keys) => ignoresAlt(io, [...altAnswers, ...keys]);
  await waitFor(io, /│ REVIEW FILES │/);
  await ignores('\x1b[1;3B');
  await send(io, shiftTab);
  await ignores();
  await send(io, enter);
  await waitFor(io, /Review your proposal/);
  await ignores('\x1bs', '\x1b[1;3B');
  await send(io, 'b');
  await send(io, '\x1b\r');
  await type(io, 'More');
  await send(io, '\x1bs');
  shows(io, 'More▏');
  await send(io, escape);
  await send(io, 's');
  await waitFor(io, /Confirm publication/);
  await ignores();
  assert.deepEqual(io.calls.submissions, []);
  await send(io, enter);
  assert.equal(io.calls.submissions[0].args[0].body, 'Adds tidy.\nMore');
});
