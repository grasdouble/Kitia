import assert from 'node:assert/strict';
import test from 'node:test';

import { isInstallationInventory } from '../index.js';

const entry = '.agents/skills/review/SKILL.md';
const file = { sha256: 'a'.repeat(64), executable: false };
const skill = {
  source_repository: 'acme/tools',
  source_path: 'skills/review',
  source_ref: 'b'.repeat(40),
  checked_catalog_trees: { [entry]: 'c'.repeat(40) },
  installed_skill_trees: { [entry]: 'c'.repeat(40) },
  verified_skill_copies: [entry],
  license_status: 'MIT',
  files: { [entry]: file, '.agents/skills/review/scripts/run.sh': file, '.claude/skills/review/SKILL.md': file },
};
const agent = {
  source_repository: 'acme/tools',
  source_path: 'agents/helper.md',
  files: { '.copilot/agents/helper.agent.md': file, '.claude/agents/helper.md': file },
};
const instruction = {
  source_repository: 'acme/tools',
  source_path: 'instructions/style.md',
  apply_to: ['**'],
  files: { '.claude/rules/style.md': file },
};

const lock = (sources, changes) => ({ lock_version: 1, catalog: 'grasdouble/Kitia', sources, ...changes });
const withSkill = (changes, id = 'review') => lock({ Team: { skills: { [id]: { ...skill, ...changes } } } });

// Read from text, as an object cannot be written with every name.
function identified(id) {
  const { source_repository, source_path } = skill;
  const record = { source_repository, source_path, files: { [`.agents/skills/${id}/SKILL.md`]: file } };
  return lock({ Team: { skills: JSON.parse(`{${JSON.stringify(id)}:${JSON.stringify(record)}}`) } });
}

test('an inventory holds what installations write, in either scope', () => {
  for (const valid of [
    lock({}),
    withSkill({}),
    identified('a-1'),
    withSkill({ source_ref: undefined, checked_catalog_trees: undefined, verified_skill_copies: undefined }),
    lock({ 'My Team': { agents: { helper: agent }, instructions: { style: instruction } } }),
  ])
    assert.equal(isInstallationInventory(valid), true);
});

test('an inventory with anything else is refused, whatever file it names', () => {
  const files = (path, value = file) => withSkill({ files: { [entry]: file, [path]: value } });
  const invalid = {
    'not an object': null,
    'an unknown field': lock({}, { extra: true }),
    'another version': lock({}, { lock_version: 2 }),
    'another catalog field': lock({}, { catalog: 'kitia' }),
    'no sources': lock([]),
    'an unsafe catalog name': lock({ 'a/b': {} }),
    'an unknown kind': lock({ Team: { plugins: {} } }),
    'records that are a list': lock({ Team: { skills: [] } }),
    'an unknown record field': withSkill({ extra: true }),
    'an identifier that leaves the skills': withSkill({}, '..'),
    ...Object.fromEntries(
      ['a/b', '__proto__', 'A', 'a\nb', 'a--b', 'x'.repeat(65)].map((id) => [`the identifier ${id}`, identified(id)]),
    ),
    'an invalid repository': withSkill({ source_repository: 'tools' }),
    'a source outside the repository': withSkill({ source_path: '../skills/review' }),
    'an invalid commit': withSkill({ source_ref: 'main' }),
    'no files': withSkill({ files: {} }),
    'no entry': withSkill({ files: { '.agents/skills/review/other.md': file } }),
    'a file of the project': files('.env'),
    'a file of another skill': files('.agents/skills/other/SKILL.md'),
    'a file reached through the skill': files('.agents/skills/review/../../../.env'),
    'an absolute path': files('/etc/hosts'),
    'a path of Windows': files('.agents/skills/review/a\\b'),
    'an invalid digest': files('.agents/skills/review/a', { ...file, sha256: 'x' }),
    'no mode': files('.agents/skills/review/a', { sha256: file.sha256 }),
    'a tree of an unknown copy': withSkill({
      installed_skill_trees: { [`.vibe/skills/review/SKILL.md`]: 'c'.repeat(40) },
    }),
    'an invalid tree': withSkill({ installed_skill_trees: { [entry]: 'c' } }),
    'a copy twice': withSkill({ verified_skill_copies: [entry, entry] }),
    'a pattern that is a text': lock({ Team: { instructions: { style: { ...instruction, apply_to: '**' } } } }),
    'an agent elsewhere': lock({ Team: { agents: { helper: { ...agent, files: { 'src/index.js': file } } } } }),
    'trees of an agent': lock({ Team: { agents: { helper: { ...agent, installed_skill_trees: {} } } } }),
  };
  for (const [name, value] of Object.entries(invalid)) assert.equal(isInstallationInventory(value), false, name);
});
