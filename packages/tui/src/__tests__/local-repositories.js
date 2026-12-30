import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

async function repository(directory, skillFiles) {
  for (const file of skillFiles) {
    await mkdir(dirname(join(directory, file)), { recursive: true });
    await writeFile(join(directory, file), '---\nname: fixture\n---\n');
  }
  const git = (...args) => execFileSync('git', ['-C', directory, ...args]);
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--no-gpg-sign', '-qm', 'base');
}

// Until the test ends, git reads each given GitHub URL from a local repository holding the listed files, and allows no
// other protocol: indexing never reaches the network.
export async function localRepositories(t, remotes) {
  const root = await mkdtemp(join(tmpdir(), 'kitia-tui-remotes-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10 }));
  const entries = Object.entries(remotes);
  const settings = { GIT_ALLOW_PROTOCOL: 'file', GIT_CONFIG_COUNT: String(entries.length) };
  for (const [index, [url, skillFiles]] of entries.entries()) {
    const directory = join(root, String(index));
    await mkdir(directory);
    await repository(directory, skillFiles);
    settings[`GIT_CONFIG_KEY_${index}`] = `url.${pathToFileURL(directory).href}.insteadOf`;
    settings[`GIT_CONFIG_VALUE_${index}`] = url;
  }
  const previous = Object.keys(settings).map((name) => [name, process.env[name]]);
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}
