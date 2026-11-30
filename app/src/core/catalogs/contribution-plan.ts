import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { CatalogError, type ResourceKind } from '../resources/model.js';
import { contributionGitEnvironment } from './contribution-github.js';
import { BASIC_DISCOVERY_ROOTS, createSourceIndex } from './discovery.js';
import type { SourceConfiguration } from './model.js';

type ProposedFile = { path: string; content: Buffer; executable: boolean };

function catalogPath(checkout: string, relative: string): fs.Stats | undefined {
  let current = checkout;
  let stat: fs.Stats | undefined;
  const parts = relative.split('/');
  if (
    parts.some((part) => {
      const name = part.replace(/[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g, '');
      return (
        !name ||
        name === '.' ||
        name === '..' ||
        /^(?:\.git|git~1)[. ]*$/i.test(name) ||
        /[\\:\x00-\x1f\x7f-\x9f]/.test(part)
      );
    })
  ) {
    throw new CatalogError(`Unsafe catalog contribution path: ${JSON.stringify(relative)}`);
  }
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    try {
      stat = fs.lstatSync(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
    if (stat.isSymbolicLink() || (index < parts.length - 1 && !stat.isDirectory())) {
      throw new CatalogError(
        `Catalog path is blocked by a file or symbolic link: ${parts.slice(0, index + 1).join('/')}`,
      );
    }
  }
  return stat;
}

export function discoverContributionDirectories(
  checkout: string,
  source: SourceConfiguration,
  kind: ResourceKind,
): string[] {
  const basic = BASIC_DISCOVERY_ROOTS[kind];
  const candidates =
    source.mode === 'basic' ? basic : source.entries.filter((entry) => entry.kind === kind).map((entry) => entry.path);
  const available = candidates.filter((candidate) => {
    try {
      if (!catalogPath(checkout, candidate)?.isDirectory()) return false;
      if (kind !== 'skill') return true;
      const root = source.mode === 'basic' ? basic[0] : candidate;
      let ancestor = candidate;
      for (;;) {
        if (catalogPath(checkout, `${ancestor}/SKILL.md`)) return false;
        if (ancestor === root) return true;
        ancestor = path.posix.dirname(ancestor);
      }
    } catch (error) {
      if (!(error instanceof CatalogError)) throw error;
      return false;
    }
  });
  if (source.mode === 'basic' && !available.length && !catalogPath(checkout, basic[0])) return [basic[0]];
  return [...new Set(available)].sort();
}

export function stagedContribution(
  checkout: string,
  source: SourceConfiguration,
  kind: ResourceKind,
  root: string,
  files: ProposedFile[],
  baseCommit: string,
) {
  if (catalogPath(checkout, root))
    throw new CatalogError(`The catalog already contains ${root}. Nothing can be overwritten.`);
  for (const file of files) {
    if (catalogPath(checkout, file.path)) throw new CatalogError(`The catalog already contains ${file.path}.`);
    const absolute = path.join(checkout, file.path);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, file.content, { flag: 'wx', mode: file.executable ? 0o755 : 0o644 });
  }
  let index;
  try {
    index = createSourceIndex(source.repository, source.name, checkout, source);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    throw new CatalogError(
      error.message.replaceAll(`${checkout}${path.sep}`, ''),
      error instanceof CatalogError ? error.code : undefined,
    );
  }
  const added = index.resources.filter(
    ({ source_path }) => source_path === root || (kind === 'skill' && source_path?.startsWith(`${root}/`)),
  );
  if (added.length !== 1 || added[0].kind !== kind || added[0].source_path !== root) {
    throw new CatalogError(
      `The catalog must discover exactly one new ${kind} at ${root}. Select another directory or exclude files discovered as separate artifacts.`,
    );
  }
  const [{ id }] = added;
  if (index.resources.some((resource) => resource !== added[0] && resource.kind === kind && resource.id === id)) {
    throw new CatalogError(`The catalog already contains ${kind}:${id}. Contributions can only add new artifacts.`);
  }
  if (index.source_ref !== baseCommit)
    throw new CatalogError('The catalog base changed. Review the contribution again.', 'STALE_SOURCE');

  const gitOptions = {
    cwd: checkout,
    env: contributionGitEnvironment(path.join(checkout, '.git')),
    encoding: 'utf8' as const,
    timeout: 15_000,
    stdio: 'pipe' as const,
  };
  const baseTree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], gitOptions).trim();
  const entries = files.map((file) => {
    const sha = createHash('sha1').update(`blob ${file.content.length}\0`).update(file.content).digest('hex');
    return `${file.executable ? '100755' : '100644'} ${sha}\t${file.path}\0`;
  });
  execFileSync('git', ['update-index', '-z', '--index-info'], { ...gitOptions, input: entries.join('') });
  const tree = execFileSync('git', ['write-tree', '--missing-ok'], gitOptions).trim();
  return { id, baseTree, tree };
}
