'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { afterEach } = require('node:test');

function setupTemporaryDirectory() {
  let temporary;
  afterEach(() => {
    if (temporary) fs.rmSync(temporary, { recursive: true, force: true });
    temporary = null;
  });
  return (prefix) => {
    temporary = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    return temporary;
  };
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function createSource(temporary, name, repository) {
  const source = path.join(temporary, name);
  const skill = path.join(source, 'skills', 'demo-skill');
  fs.mkdirSync(skill, { recursive: true });
  fs.writeFileSync(
    path.join(skill, 'SKILL.md'),
    [
      '---',
      'name: demo-skill',
      'description: A generated source skill.',
      'license: MIT',
      '---',
      '',
      'Synthetic body that must not appear in the index.',
      '',
    ].join('\n'),
  );
  execFileSync('git', ['init', '--quiet', source]);
  execFileSync('git', ['-C', source, 'remote', 'add', 'origin', repository]);
  execFileSync('git', ['-C', source, 'add', '.']);
  execFileSync('git', [
    '-C',
    source,
    '-c',
    'user.name=Catalog fixtures',
    '-c',
    'user.email=fixtures@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--quiet',
    '-m',
    'Add synthetic skill',
  ]);
  return source;
}

const nodeScriptSpawn = (script) => (command, args, options) => {
  assert.equal(command, 'gh');
  return spawn(process.execPath, [script, ...args], options);
};

function skillTreeFixture(args, files = {}, expectedObject) {
  const match = /^repos\/[^/]+\/[^/]+\/git\/trees\/([^?]+)\?recursive=1$/.exec(args.at(-1));
  assert.deepEqual(args.slice(0, -1), ['api', '--hostname', 'github.com']);
  assert.ok(match, `Expected an exact Git tree lookup: ${args.join(' ')}`);
  const object = decodeURIComponent(match[1]);
  if (expectedObject) assert.equal(object, expectedObject);
  const [sha] = object.split(':');
  assert.match(sha, /^[a-f0-9]{40}$/);
  return {
    status: 0,
    stdout: JSON.stringify({
      sha,
      truncated: false,
      tree: [
        { type: 'blob', mode: '100644', path: 'SKILL.md', sha: 'f'.repeat(40) },
        ...Object.entries(files).map(([path, text]) => ({
          type: 'blob',
          mode: '100644',
          path,
          sha: createHash('sha1')
            .update(`blob ${Buffer.byteLength(text)}\0`)
            .update(text)
            .digest('hex'),
        })),
      ],
    }),
  };
}

module.exports = { createSource, nodeScriptSpawn, setupTemporaryDirectory, skillTreeFixture, writeJson };
