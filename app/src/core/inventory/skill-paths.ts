import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { contributionGitEnvironment } from '../catalogs/contribution-github.js';
import { targetPath } from '../installations/files.js';
import { CatalogError } from '../resources/model.js';

export function isHiddenSkillPath(relative: string): boolean {
  return relative.split('/').some((name) => name.startsWith('.'));
}

export function isSkillIgnoreRule(relative: string): boolean {
  const parts = relative.split('/');
  return parts.pop() === '.gitignore' && !parts.some((name) => name.startsWith('.'));
}

function statIfPresent(file: string): fs.Stats | undefined {
  try {
    return fs.lstatSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

function copyIgnoreRules(source: string, observed: fs.Stats, dest: string): void {
  const fd = fs.openSync(source, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const actual = fs.fstatSync(fd);
    if (!actual.isFile() || actual.dev !== observed.dev || actual.ino !== observed.ino)
      throw new CatalogError('A skill ignore file changed while reading its rules. Retry the operation.');
    const maxSize = 2 * 1024 * 1024;
    if (actual.size > maxSize) throw new CatalogError('Skill ignore files cannot exceed 2 MiB.');
    const bytes = Buffer.allocUnsafe(actual.size);
    let offset = 0;
    while (offset < bytes.length) {
      const count = fs.readSync(fd, bytes, offset, bytes.length - offset, null);
      if (!count) break;
      offset += count;
    }
    const after = fs.fstatSync(fd);
    if (
      offset !== bytes.length ||
      after.size !== actual.size ||
      after.mtimeMs !== actual.mtimeMs ||
      after.ctimeMs !== actual.ctimeMs
    )
      throw new CatalogError('A skill ignore file changed while reading its rules. Retry the operation.');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, bytes);
  } finally {
    fs.closeSync(fd);
  }
}

// Git sees only the supplied defaults and verified rules from this skill, never
// installed data or project, user, system or repository rules.
export function scanSkillPaths(
  root: string,
  directory: string,
  {
    known = [],
    walk = true,
    maxEntries,
    defaultExcludes,
  }: { known?: Iterable<string>; walk?: boolean; maxEntries?: number; defaultExcludes?: string } = {},
) {
  const absolute = targetPath(root, directory);
  const prefix = `${directory}/`;
  const entries = new Map<string, fs.Dirent>();
  const ignored = new Set<string>();
  const tracked: string[] = [];
  for (const file of known) {
    if (!file.startsWith(prefix)) continue;
    const relative = file.slice(prefix.length);
    if (/[\\:\0]/.test(relative) || relative.split('/').some((part) => !part || part === '.' || part === '..'))
      throw new CatalogError(`Unsafe skill path: ${JSON.stringify(file)}`);
    if (!isHiddenSkillPath(relative) || isSkillIgnoreRule(relative)) tracked.push(relative);
  }
  const knownChildren = new Map<string, Set<string>>();
  if (!walk) {
    for (const relative of tracked) {
      for (let parent = path.posix.dirname(relative); parent !== '.';) {
        const ancestor = path.posix.dirname(parent);
        const key = ancestor === '.' ? '' : ancestor;
        let children = knownChildren.get(key);
        if (!children) knownChildren.set(key, (children = new Set()));
        if (children.has(parent)) break;
        children.add(parent);
        parent = ancestor;
      }
    }
  }
  let scratch: string | undefined;
  let env: NodeJS.ProcessEnv | undefined;
  let excludesFile: string | undefined;
  function initializeScratch() {
    if (!scratch) {
      scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'kitia-skill-ignore-'));
      env = contributionGitEnvironment(scratch);
      execFileSync('git', ['init', '--quiet', '--template=', scratch], { env, stdio: 'pipe', timeout: 10_000 });
      excludesFile = path.join(scratch, '.git', 'kitia-excludes');
      if (defaultExcludes) fs.writeFileSync(excludesFile, defaultExcludes);
    }
    return scratch;
  }
  function match(candidates: string[]) {
    if (!scratch || !candidates.length) return;
    try {
      const result = execFileSync(
        'git',
        [
          '-C',
          scratch,
          '-c',
          `core.excludesFile=${excludesFile}`,
          '-c',
          'core.fsmonitor=false',
          'check-ignore',
          '--no-index',
          '-z',
          '--stdin',
        ],
        {
          env,
          input: `${candidates.join('\0')}\0`,
          encoding: 'utf8',
          stdio: ['pipe', 'pipe', 'pipe'],
          timeout: 10_000,
        },
      );
      for (const relative of result.split('\0')) {
        if (relative && relative !== 'SKILL.md') ignored.add(`${prefix}${relative.replace(/\/$/, '')}`);
      }
    } catch (error) {
      if (!(error && typeof error === 'object' && 'status' in error && error.status === 1))
        throw new CatalogError('Could not apply the skill’s Git ignore rules.');
    }
  }
  try {
    if (defaultExcludes) initializeScratch();
    let level = [''];
    let count = 0;
    while (level.length) {
      const next: string[] = [];
      const candidates = new Map<string, fs.Dirent>();
      for (const relative of level) {
        const folder = path.join(absolute, relative);
        const stat = statIfPresent(folder);
        if (!stat?.isDirectory() || stat.isSymbolicLink()) continue;
        const rule = path.join(folder, '.gitignore');
        const observed = statIfPresent(rule);
        if (observed?.isFile()) copyIgnoreRules(rule, observed, path.join(initializeScratch(), relative, '.gitignore'));
        if (!walk) {
          for (const child of knownChildren.get(relative) ?? []) next.push(child);
          continue;
        }
        for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
          if (entry.name.startsWith('.') && !(entry.name === '.gitignore' && entry.isFile())) continue;
          candidates.set(path.posix.join(relative, entry.name), entry);
        }
      }
      match(
        walk
          ? [...candidates].map(([file, entry]) => (entry.isDirectory() ? `${file}/` : file))
          : next.map((dir) => `${dir}/`),
      );
      for (const [file, entry] of candidates) {
        if (ignored.has(`${prefix}${file}`)) continue;
        if (maxEntries !== undefined && ++count > maxEntries)
          throw new CatalogError(`Skills with more than ${maxEntries} entries cannot be contributed.`);
        entries.set(`${prefix}${file}`, entry);
        if (entry.isDirectory()) next.push(file);
      }
      level = next.filter((child) => !ignored.has(`${prefix}${child}`));
    }
    match(tracked);
    return { entries, ignored };
  } finally {
    if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
  }
}
