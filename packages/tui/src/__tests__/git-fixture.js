import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

// A repository that Git reads instead of the one of the Fixture catalog. Git gets no other configuration, so nothing
// reaches the network. `later` holds the message and the files of the commits after the first one. `inGitOnly` are files
// whose names the disk may not keep apart. Returns the reference of the last commit.
export async function serveFixtureRepository(t, files, later = [], inGitOnly = {}) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-tui-source-'));
  const repository = join(root, 'team-tools');
  const configuration = join(root, 'gitconfig');
  await writeFile(
    configuration,
    `[url "${pathToFileURL(repository).href}"]\n\tinsteadOf = https://github.com/fixture/team-tools\n[protocol "https"]\n\tallow = never\n`,
  );
  const previous = {
    GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL,
    GIT_CONFIG_NOSYSTEM: process.env.GIT_CONFIG_NOSYSTEM,
  };
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: configuration, GIT_CONFIG_NOSYSTEM: '1' });
  t.after(async () => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(root, { recursive: true, force: true, maxRetries: 10 });
  });
  const store = async (changed) => {
    for (const [path, contents] of Object.entries(changed)) {
      await mkdir(dirname(join(repository, path)), { recursive: true });
      await writeFile(join(repository, path), contents);
    }
  };
  await store(files);
  const git = async (...args) =>
    (await run('git', ['-C', repository, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args]))
      .stdout;
  await git('init', '--quiet', '--initial-branch=main');
  await git('config', 'uploadpack.allowAnySHA1InWant', 'true');
  const commit = async (message) => {
    await git('add', '--all');
    await git('-c', 'commit.gpgsign=false', 'commit', '--quiet', `--message=${message}`);
  };
  await commit('Initial');
  for (const [message, changed] of later) {
    await store(changed);
    await commit(message);
  }
  if (Object.keys(inGitOnly).length) {
    await git('config', 'core.ignorecase', 'false');
    await git('config', 'core.precomposeunicode', 'false');
    for (const [path, contents] of Object.entries(inGitOnly)) {
      await writeFile(join(root, 'blob'), contents);
      const blob = (await git('hash-object', '-w', join(root, 'blob'))).trim();
      await git('update-index', '--add', '--cacheinfo', `100644,${blob},${path}`);
    }
    await git('-c', 'commit.gpgsign=false', 'commit', '--quiet', '--message=Names');
  }
  return (await git('rev-parse', 'HEAD')).trim();
}
