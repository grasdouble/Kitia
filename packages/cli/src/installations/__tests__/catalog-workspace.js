import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';

import { runCli } from '../../command-line/index.js';

export const lockPath = '.agents/kitia-lock.json';

export async function put(root, path, contents, mode = 0o644) {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), contents, { mode });
}

export const read = (root, path) => readFile(join(root, path), 'utf8');

export const exists = (root, path) =>
  stat(join(root, path)).then(
    () => true,
    () => false,
  );

// A project, a home directory, and catalogs whose GitHub repositories are local.
export async function workspace(t, repository = 'acme/tools') {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'kitia-older-inventory-')));
  const [project, home, configDir, upstream] = ['project', 'home', 'config', repository].map((name) =>
    join(directory, name),
  );
  await Promise.all([project, home, upstream].map((path) => mkdir(path, { recursive: true })));
  const saved = { ...process.env };
  Object.assign(process.env, {
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `url.${pathToFileURL(directory).href}/.insteadOf`,
    GIT_CONFIG_VALUE_0: 'https://github.com/',
  });
  t.after(async () => {
    for (const name of Object.keys(process.env)) if (name.startsWith('GIT_CONFIG')) delete process.env[name];
    Object.assign(process.env, saved);
    await rm(directory, { force: true, recursive: true });
  });
  const git = (...args) => execFileSync('git', ['-C', upstream, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  const commit = () => {
    git('add', '-Af');
    git('-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '--no-gpg-sign', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  // `input` and `output` tell which ends are a terminal.
  async function execute(args, { input = false, output = false, answer } = {}) {
    let out = '';
    let err = '';
    const stdin = Object.assign(new PassThrough(), { isTTY: input });
    const write = (chunk, _encoding, done) => {
      out += chunk;
      done();
    };
    const stdout = Object.assign(new Writable({ write }), { isTTY: output });
    if (answer) stdin.write(`${answer}\n`);
    const stderr = { write: (text) => (err += text) };
    const status = await runCli(args, { cwd: project, home, configDir, env: process.env, stdin, stdout, stderr });
    return { status, out, err };
  }
  const answers = (answer, ...args) => execute(args, { input: Boolean(answer), output: Boolean(answer), answer });
  const run = (...args) => answers(args.includes('--json') ? null : 'y', ...args);
  const succeeds = async (...args) => {
    const result = await run(...args);
    assert.equal(result.status, 0, `${args.join(' ')}\n${result.out}${result.err}`);
    return result.out;
  };
  const register = (names = ['Team']) =>
    put(
      configDir,
      'catalogSources.json',
      JSON.stringify(
        names.map((name) => ({
          id: name.toLowerCase(),
          name,
          url: `https://github.com/${name === 'Team' ? repository : `acme/${name.toLowerCase()}`}`,
          setup: 'basic',
        })),
      ),
    );
  await register();
  return {
    directory,
    project,
    home,
    upstream,
    git,
    commit,
    execute,
    answers,
    run,
    succeeds,
    register,
    lock: async () => JSON.parse(await read(project, lockPath)),
    writeLock: (sources) =>
      put(project, lockPath, JSON.stringify({ lock_version: 1, catalog: 'grasdouble/Kitia', sources })),
  };
}
