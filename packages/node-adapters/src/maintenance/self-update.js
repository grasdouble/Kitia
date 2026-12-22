import { execFile as nodeExecFile, spawn as nodeSpawn } from 'node:child_process';
import { once } from 'node:events';
import { realpath as nodeRealpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const PACKAGE_NAME = '@grasdouble/kitia';
const ENTRY_PATH = path.join('dist', 'kitia.js');
const MANAGERS = {
  npm: {
    inspect: ['root', '--global'],
    update: ['install', '--global', `${PACKAGE_NAME}@latest`],
  },
  pnpm: {
    inspect: ['list', '--global', '--depth=0', '--json'],
    update: ['update', '--global', '--latest', PACKAGE_NAME],
  },
};

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function pnpmDependency(project) {
  if (!object(project) || !object(project.dependencies)) return undefined;
  const dependency = project.dependencies[PACKAGE_NAME];
  if (!object(dependency) || dependency.from !== PACKAGE_NAME) return undefined;
  return dependency;
}

function isLink(value) {
  return typeof value === 'string' && value.startsWith('link:');
}

function validGlobalDependency(dependency) {
  return (
    dependency &&
    typeof dependency.version === 'string' &&
    !isLink(dependency.version) &&
    !isLink(dependency.resolved) &&
    typeof dependency.path === 'string' &&
    path.isAbsolute(dependency.path)
  );
}

function commandFor(manager, operation, platform, env) {
  const args = MANAGERS[manager][operation];
  if (platform !== 'win32') return [manager, args];
  return [env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', [manager, ...args].join(' ')]];
}

export function createSelfUpdateAdapter({
  execFile = promisify(nodeExecFile),
  spawn = nodeSpawn,
  realpath = nodeRealpath,
  home = homedir(),
  env = process.env,
  platform = process.platform,
  cwd = home,
} = {}) {
  async function canonical(file) {
    try {
      return await realpath(file);
    } catch {
      return undefined;
    }
  }

  async function inspectNpm(entry, running) {
    try {
      const [file, args] = commandFor('npm', 'inspect', platform, env);
      const { stdout } = await execFile(file, args, { cwd, env, timeout: 10_000, windowsHide: true });
      const root = stdout.trim();
      if (!path.isAbsolute(root)) return [];
      const globalRoot = await canonical(root);
      if (!globalRoot) return [];
      const location = path.join(globalRoot, PACKAGE_NAME);
      const installedEntry = path.join(location, ENTRY_PATH);
      return installedEntry === running ? [{ manager: 'npm', location }] : [];
    } catch {
      return [];
    }
  }

  async function matchesPnpmProject(project, entryModules, running) {
    const dependency = pnpmDependency(project);
    if (!validGlobalDependency(dependency)) return false;
    const dependencyModules = await canonical(path.dirname(path.dirname(dependency.path)));
    const projectModules =
      typeof project.path === 'string' && path.isAbsolute(project.path)
        ? await canonical(path.join(project.path, 'node_modules'))
        : undefined;
    if (dependencyModules !== entryModules && projectModules !== entryModules) return false;
    return (await canonical(path.join(dependency.path, ENTRY_PATH))) === running;
  }

  async function findPnpmLocation(projects, entry, running) {
    if (!Array.isArray(projects)) return [];
    const modulesPath = path.dirname(path.dirname(path.dirname(path.dirname(entry))));
    if (path.basename(modulesPath) !== 'node_modules') return [];
    const entryModules = await canonical(modulesPath);
    if (!entryModules) return [];
    for (const project of projects) {
      if (await matchesPnpmProject(project, entryModules, running)) {
        return [{ manager: 'pnpm', location: path.join(entryModules, PACKAGE_NAME) }];
      }
    }
    return [];
  }

  async function inspectPnpm(entry, running) {
    try {
      const [file, args] = commandFor('pnpm', 'inspect', platform, env);
      const { stdout } = await execFile(file, args, { cwd, env, timeout: 10_000, windowsHide: true });
      return await findPnpmLocation(JSON.parse(stdout), entry, running);
    } catch {
      return [];
    }
  }

  async function detect(entry) {
    if (!entry) return undefined;
    const running = await canonical(entry);
    if (!running) return undefined;
    const candidates = (await Promise.all([inspectNpm(entry, running), inspectPnpm(entry, running)])).flat();
    return candidates.length === 1 ? candidates[0] : undefined;
  }

  return {
    async prepare(entry = process.argv[1]) {
      const installation = await detect(entry);
      if (!installation) return null;
      return {
        manager: installation.manager,
        async apply() {
          const current = await detect(entry);
          if (current?.manager !== installation.manager || current.location !== installation.location) {
            throw new Error(
              'The global installation could not be verified immediately before update. No update was run.',
            );
          }
          const [file, args] = commandFor(installation.manager, 'update', platform, env);
          const child = spawn(file, args, { cwd, env, stdio: 'inherit', windowsHide: true });
          const [code, signal] = await once(child, 'close');
          if (code !== 0) {
            throw new Error(`${installation.manager} could not update Kitia (${signal ?? `exit ${code}`}).`);
          }
          return path.join(installation.location, ENTRY_PATH);
        },
      };
    },
  };
}
