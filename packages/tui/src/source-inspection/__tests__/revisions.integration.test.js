import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import {
  altAnswers,
  click,
  down,
  enter,
  escape,
  installOutdated,
  lastFrame,
  openAdd,
  openDashboard,
  press,
  screen,
  send,
  up,
  waitFor,
} from '../../__tests__/dashboard-harness.js';
import { serveFixtureRepository } from '../../__tests__/git-fixture.js';
import { unreachableRepositories } from '../../__tests__/remote-repositories.js';

const file = (step) => `---\nname: skill-01\ndescription: Reviews.\nlicense: MIT\n---\nStep ${step}.\n`;
const manifest = (version) => JSON.stringify({ name: 'flow', version, description: 'Flow.' });
const paths = { skill: 'skills/skill-01/SKILL.md', plugin: 'plugins/flow/.claude-plugin/plugin.json' };
const long = 'a subject that is much longer than the terminal is wide, '.repeat(5);
const history = Array.from({ length: 16 }, (_value, index) => [
  index === 14 ? long : `step ${index + 1}`,
  { [paths.skill]: file(index + 1), ...(index === 3 && { [paths.plugin]: manifest('2.0.0') }) },
]);

async function served(t) {
  const sourceRef = await serveFixtureRepository(
    t,
    { [paths.skill]: file(0), [paths.plugin]: manifest('1.0.0') },
    history,
  );
  const described = { description: 'Reviews.', license_status: 'MIT', source_tree: 'c'.repeat(40) };
  return {
    sourceRef,
    resources: [{ id: 'skill-01', kind: 'skill', source_path: 'skills/skill-01', ...described }],
    plugins: [
      { marketplace: 'team', client: 'claude', id: 'flow@team', sourcePath: 'plugins/flow', description: 'Flow.' },
    ],
  };
}

const commits = (io) =>
  screen(io).flatMap(
    (line) => /│ (› )?([\da-f]{7}) +(\d{4}-\d\d-\d\d) {2}(\S.*?) *│/.exec(line)?.slice(1, 5).join('|') ?? [],
  );
const subjects = (io) => commits(io).map((commit) => commit.split('|')[3]);

test('the commits of a resource have one row each with their full date, in a window that follows the selection', async (t) => {
  const io = await openAdd(t, 160, 50, await served(t));
  await send(io, 'v');
  await waitFor(io, /RESOURCE REVISIONS/);
  assert.match(lastFrame(io), /│ Fixture \/ skill:skill-01 +│/);
  assert.match(lastFrame(io), /│ Select a commit, then choose the installation scope\. +│/);
  assert.match(lastFrame(io), /│ Showing 1-14 of 17 commits\. +│/);
  assert.match(lastFrame(io), /ENTER CONTINUE[\s\S]*↑↓ SELECT · ESC BACK/);
  assert.equal(commits(io).length, 14);
  assert.match(commits(io)[0], /^› \|/);
  assert.equal(subjects(io)[0], 'step 16');
  assert.match(subjects(io)[1], /^a subject that is much longer .*\.\.\.$/);

  await press(io, up);
  assert.match(lastFrame(io), /Showing 4-17 of 17 commits/);
  assert.equal(subjects(io).at(-1), 'Initial');
  await press(io, down);
  assert.match(lastFrame(io), /Showing 1-14 of 17 commits/);
  await click(io, 'step 13');
  await waitFor(io, /INSTALL OPTIONS[\s\S]*Selected commit: [\da-f]{40}\./);
});

test('V in the inventory replaces the copy with the chosen commit, after a question', async (t) => {
  const io = await openDashboard(t, 160, 80, await served(t));
  await installOutdated(io, 'skill-01');
  await waitFor(io, /Update available/);
  await send(io, 'v');
  await waitFor(io, /│ Select a commit to update; the catalog pin remains unchanged\. +│/);
  assert.match(lastFrame(io), /ENTER UPDATE/);
  await press(io, down, 2);
  assert.match(commits(io)[2], /^› \|.*\|step 14$/);
  for (const key of altAnswers) await send(io, key);
  assert.match(commits(io)[2], /^› \|.*\|step 14$/);
  await send(io, enter);
  await waitFor(io, /CONFIRM UPDATE/);
  assert.match(lastFrame(io), /Replace the installed skill:skill-01 with the selected/);
  assert.match(lastFrame(io), /Selected revision: [\da-f]{40}/);
  const installed = () => readFile(join(io.root, 'user', '.agents', 'skills', 'skill-01', 'SKILL.md'), 'utf8');
  assert.equal(await installed(), '---\nname: skill-01\n---\n');
  await send(io, 'y');
  await waitFor(io, /MESSAGE/);
  assert.equal(await installed(), file(14));
});

test('a resource without commits says so', async (t) => {
  const { resources, ...options } = await served(t);
  const io = await openAdd(t, 160, 50, { ...options, resources: [{ ...resources[0], source_path: 'skills/missing' }] });
  await send(io, 'v');
  await waitFor(io, /VERSIONS FAILED[\s\S]*No commits found for Fixture:skill:skill-01\./);
  await send(io, escape);
  assert.doesNotMatch(lastFrame(io), /VERSIONS FAILED/);
});

test('commits that cannot be listed name the repository and the path', async (t) => {
  const options = await served(t);
  const io = await openAdd(t, 160, 50, options);
  unreachableRepositories(t);
  await send(io, 'v');
  await waitFor(io, /VERSIONS FAILED/);
  const text = lastFrame(io).replace(/[│\s]+/g, ' ');
  assert.match(text, /Cannot list GitHub commit history for \S+\/\S+\/skills\/skill-01\/SKILL\.md: Command failed/);
});

test('the revisions of a plugin tell its versions, and open its source at that commit', async (t) => {
  const io = await openAdd(t, 160, 50, await served(t));
  await press(io, down);
  await send(io, 'v');
  await waitFor(io, /┌─ PLUGIN REVISIONS ─/);
  const listed = screen(io).flatMap((line) => /│ ((?:› )?\d{4}-\d\d-\d\d [\da-f]{7} .*?) *│/.exec(line)?.[1] ?? []);
  assert.match(listed[0], /^› \S+ \S+ 2\.0\.0 step 16$/);
  assert.match(listed.at(-1), /^\S+ \S+ 1\.0\.0 Initial$/);
  assert.match(lastFrame(io), /ENTER PREVIEW \/ AUDIT/);
  await press(io, up);
  await send(io, enter);
  await waitFor(io, /SOURCE PREVIEW · Fixture \/ plugin:flow/);
  assert.match(lastFrame(io), /"version":"1\.0\.0"/);
});
