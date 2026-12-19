import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { TextDecoder } from 'node:util';

import type { SkillTreeBlob } from '../catalogs/skill-tree.js';
import { trackedPaths } from '../installations/files.js';
import { CatalogError, type ResourceKind } from '../resources/model.js';
import { findUnmanagedArtifacts } from './discovery.js';
import { readInstallState } from './inventory.js';
import type { FileFingerprint } from './model.js';
import { isSkillIgnoreRule, scanSkillPaths } from './skill-paths.js';

const MAX_FILE_SIZE = 2 * 1024 * 1024;
const MAX_TOTAL_SIZE = 8 * 1024 * 1024;
const MAX_ENTRIES = 512;
const SKILL_ADDITION_EXCLUDES = 'node_modules/\n.DS_Store\n__pycache__/\n';
const EXCLUDED = /^(?:\.git|\.hg|\.svn|\.DS_Store|\.cache|\.pytest_cache|__pycache__|node_modules)$/i;
const SECRET =
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|\b(?:github_pat_[\w]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|(?:AKIA|ASIA)[A-Z0-9]{16}|xox[baprs]-[\w-]{10,}|sk-(?:proj-)?[\w-]{20,}|AIza[\w-]{35})\b|\b(?:[\w-]*(?:api[_-]?key|token|secret|password|credential))\s*["']?\s*[:=]\s*["'][^\s"'${}<>]{12,}["']/i;
const SECRET_FILENAME =
  /^(?:\.env(?:\.(?!example$|sample$|template$).+)?|id_(?:rsa|dsa|ecdsa|ed25519)|credentials\.json|\.netrc|\.npmrc)$/i;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export type ContributionLocalFile = {
  source: string;
  relative: string;
  content: Buffer;
  executable: boolean;
  sha256: string;
  text: string | null;
  secret: boolean;
};
type TrackedContributionFile = ContributionLocalFile & { deleted?: true };

export function unmanagedContributionCopies(root: string, kind: ResourceKind, id: string): string[] {
  return (
    findUnmanagedArtifacts(root, trackedPaths(readInstallState(root))).find(
      (artifact) => artifact.kind === kind && artifact.id === id,
    )?.paths ?? []
  );
}

function localPath(root: string, relative: string): string {
  let current = root;
  const parts = relative.split('/');
  for (const [index, part] of parts.entries()) {
    if (!part || part === '.' || part === '..' || /[\\:\x00-\x1f\x7f-\x9f]/.test(part)) {
      throw new CatalogError(`Unsafe local contribution path: ${JSON.stringify(relative)}`);
    }
    current = path.join(current, part);
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink()) {
      throw new CatalogError(`Symbolic links cannot be contributed: ${relative}`);
    }
    if (index < parts.length - 1 && !stat.isDirectory()) {
      throw new CatalogError(`Local contribution path is blocked by a non-directory: ${relative}`);
    }
  }
  return current;
}

function gitIgnored(root: string, sources: string[]): Set<string> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  if (!sources.length) return new Set();
  try {
    return new Set(
      execFileSync('git', ['-C', root, '-c', 'core.fsmonitor=false', 'check-ignore', '-z', '--stdin'], {
        env,
        encoding: 'utf8',
        input: `${sources.join('\0')}\0`,
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: 10000,
      })
        .split('\0')
        .filter(Boolean),
    );
  } catch (error) {
    const failure = error as { status?: number; stderr?: string };
    if (failure.status === 1 || (failure.status === 128 && /not a git repository/i.test(failure.stderr ?? ''))) {
      return new Set();
    }
    throw new CatalogError('Could not determine which local files Git ignores.');
  }
}

function readRegularFile(root: string, relative: string, remaining: number): { content: Buffer; executable: boolean } {
  const file = localPath(root, relative);
  const observed = fs.lstatSync(file);
  if (!observed.isFile()) throw new CatalogError(`Only regular files can be contributed: ${relative}`);
  const descriptor = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const before = fs.fstatSync(descriptor);
    const limit = Math.min(MAX_FILE_SIZE, remaining);
    if (!before.isFile() || before.dev !== observed.dev || before.ino !== observed.ino) {
      throw new CatalogError(`Local file changed while preparing the contribution: ${relative}`);
    }
    if (before.size > limit) {
      throw new CatalogError(`Contribution exceeds the 2 MiB file or 8 MiB total limit: ${relative}`);
    }
    const content = Buffer.allocUnsafe(before.size);
    let offset = 0;
    while (offset < content.length) {
      const length = fs.readSync(descriptor, content, offset, content.length - offset, null);
      if (!length) break;
      offset += length;
    }
    const after = fs.lstatSync(localPath(root, relative));
    if (
      offset !== content.length ||
      before.size !== after.size ||
      before.mtimeMs !== after.mtimeMs ||
      before.ctimeMs !== after.ctimeMs ||
      before.dev !== after.dev ||
      before.ino !== after.ino
    ) {
      throw new CatalogError(`Local file changed while preparing the contribution: ${relative}`);
    }
    return { content, executable: Boolean(before.mode & 0o111) };
  } finally {
    fs.closeSync(descriptor);
  }
}

export function containsContributionSecret(value: string): boolean {
  return SECRET.test(value);
}

export function contributionLocalFile(
  source: string,
  relative: string,
  content: Buffer,
  executable: boolean,
  sha256 = createHash('sha256').update(content).digest('hex'),
) {
  let text: string | null = null;
  if (!content.includes(0)) {
    try {
      text = decoder.decode(content);
    } catch {
      // Binary files are represented by their byte count and digest in the review.
    }
  }
  const secret =
    SECRET_FILENAME.test(path.posix.basename(source)) ||
    containsContributionSecret(text ?? content.toString('latin1')) ||
    (text === null && containsContributionSecret(content.toString('utf16le')));
  return {
    source,
    relative,
    content,
    executable,
    sha256,
    text: secret ? null : text,
    secret,
  };
}

export function readTrackedContributionFiles(
  root: string,
  kind: ResourceKind,
  copy: string,
  expected: ReadonlyMap<string, FileFingerprint>,
  excluded: string[],
  tracked: ReadonlySet<string> | undefined,
  legacyTree: ReadonlyMap<string, SkillTreeBlob> | undefined,
) {
  const folder = path.posix.dirname(copy);
  const candidates = new Set(expected.keys());
  const legacyDeletions = new Set<string>();
  if (legacyTree) {
    for (const relative of legacyTree.keys()) {
      if (relative === 'SKILL.md') continue;
      const file = `${folder}/${relative}`;
      candidates.add(file);
      if (isSkillIgnoreRule(relative)) legacyDeletions.add(file);
    }
  }
  const sources = new Set<string>();
  const { entries, ignored: automatic } =
    kind === 'skill'
      ? scanSkillPaths(root, folder, { maxEntries: MAX_ENTRIES, defaultExcludes: SKILL_ADDITION_EXCLUDES })
      : { entries: undefined, ignored: new Set<string>() };
  if (entries) {
    for (const [file, entry] of entries) {
      if (entry.isFile()) sources.add(file);
      else if (!entry.isDirectory() && !candidates.has(file)) automatic.add(file);
    }
  }
  for (const source of sources) candidates.add(source);
  if (candidates.size > MAX_ENTRIES)
    throw new CatalogError(`Skills with more than ${MAX_ENTRIES} entries cannot be contributed.`);
  const omit = new Set(excluded);
  if (excluded.some((source) => !candidates.has(source) && !automatic.has(source)))
    throw new CatalogError('An excluded file is not in the selected installation.');
  for (const source of excluded) automatic.add(source);
  const result: TrackedContributionFile[] = [];
  let remaining = MAX_TOTAL_SIZE;
  let ignoredLegacyDeletions: ReadonlySet<string> | undefined;
  for (const source of [...candidates].sort()) {
    const baseline = expected.get(source);
    const relative = source.slice(folder.length + 1);
    const historical = legacyTree?.get(relative);
    const ignored = automatic.has(source);
    if (omit.has(source) || (ignored && !baseline && !historical)) continue;
    if (!baseline && !historical && tracked?.has(source)) {
      automatic.add(source);
      continue;
    }
    let bytes;
    try {
      bytes = readRegularFile(root, source, remaining);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      if (sources.has(source)) throw new CatalogError(`Local file changed while preparing the contribution: ${source}`);
      if (!baseline) {
        if (!legacyDeletions.has(source)) continue;
        // The historical exception applies to shipped rules, not local additions.
        ignoredLegacyDeletions ??= scanSkillPaths(root, folder, { known: legacyDeletions, walk: false }).ignored;
        if (ignoredLegacyDeletions.has(source)) {
          automatic.add(source);
          continue;
        }
      }
      automatic.delete(source);
      const file = contributionLocalFile(source, relative, Buffer.alloc(0), false);
      result.push({ ...file, secret: false, deleted: true });
      continue;
    }
    automatic.delete(source);
    if (historical && baseline === undefined) {
      const blob = createHash('sha1').update(`blob ${bytes.content.length}\0`).update(bytes.content).digest('hex');
      if (
        blob === historical.sha &&
        (process.platform === 'win32' || bytes.executable === (historical.mode === '100755'))
      )
        continue;
    }
    const sha256 = createHash('sha256').update(bytes.content).digest('hex');
    if (sha256 === baseline?.sha256 && (process.platform === 'win32' || bytes.executable === baseline.executable))
      continue;
    remaining -= bytes.content.length;
    result.push(contributionLocalFile(source, relative, bytes.content, bytes.executable, sha256));
  }
  return { files: result, excluded: [...automatic].sort() };
}

export function readPluginPackageFiles(root: string) {
  const sources: string[] = [];
  let entries = 0;
  function visit(folder: string) {
    const children = fs.readdirSync(folder ? localPath(root, folder) : root, { withFileTypes: true });
    let count = 0;
    for (const entry of children) {
      // Only a package checkout's own Git bookkeeping is not part of the package.
      if (!folder && entry.name === '.git' && (entry.isFile() || entry.isDirectory())) continue;
      const source = folder ? `${folder}/${entry.name}` : entry.name;
      if (++entries > MAX_ENTRIES) throw new CatalogError(`Plugin packages are limited to ${MAX_ENTRIES} entries.`);
      if (EXCLUDED.test(entry.name))
        throw new CatalogError(`Remove local metadata or dependencies before reviewing: ${source}`);
      if (entry.isDirectory()) visit(source);
      else if (entry.isFile()) sources.push(source);
      else throw new CatalogError(`Only regular files and directories can be contributed: ${source}`);
      count++;
    }
    if (!count) throw new CatalogError(`Git cannot preserve an empty package directory: ${folder || root}`);
  }
  visit('');
  const ignored = gitIgnored(root, sources);
  if (ignored.size)
    throw new CatalogError(
      `Remove Git-ignored files from the editable package before reviewing: ${[...ignored].sort().join(', ')}`,
    );
  let remaining = MAX_TOTAL_SIZE;
  return sources.sort().map((source) => {
    const { content, executable } = readRegularFile(root, source, remaining);
    remaining -= content.length;
    return contributionLocalFile(source, source, content, executable);
  });
}

export function readContributionFiles(root: string, kind: ResourceKind, copy: string, excluded: string[]) {
  const omit = new Set(excluded);
  if (omit.has(copy)) throw new CatalogError('The artifact entry file cannot be excluded.');
  const folder = kind === 'skill' ? path.posix.dirname(copy) : null;
  const candidates: string[] = [];
  const automatic: string[] = [];
  let entries = 0;
  function visit(relative: string) {
    for (const entry of fs.readdirSync(localPath(root, relative), { withFileTypes: true })) {
      const source = `${relative}/${entry.name}`;
      if (++entries > MAX_ENTRIES)
        throw new CatalogError(`Skills with more than ${MAX_ENTRIES} entries cannot be contributed.`);
      if (entry.isSymbolicLink()) throw new CatalogError(`Symbolic links cannot be contributed: ${source}`);
      if (EXCLUDED.test(entry.name)) automatic.push(source);
      else if (entry.isDirectory()) visit(source);
      else if (entry.isFile()) candidates.push(source);
      else throw new CatalogError(`Only regular files can be contributed: ${source}`);
    }
  }
  if (folder) visit(folder);
  else candidates.push(copy);
  if (!candidates.includes(copy)) throw new CatalogError('The selected artifact entry file no longer exists.');
  for (const source of omit) {
    if (!candidates.includes(source) && !automatic.includes(source)) {
      throw new CatalogError(`Excluded file is not in the selected artifact: ${JSON.stringify(source)}`);
    }
  }
  const ignored = gitIgnored(
    root,
    candidates.filter((source) => source !== copy),
  );
  const tracked = trackedPaths(readInstallState(root));
  const files: ContributionLocalFile[] = [];
  let remaining = MAX_TOTAL_SIZE;
  for (const source of candidates.sort()) {
    if (omit.has(source) || ignored.has(source) || tracked.has(source)) {
      if (source === copy) throw new CatalogError('The selected artifact is no longer unmanaged.');
      automatic.push(source);
      continue;
    }
    const { content, executable } = readRegularFile(root, source, remaining);
    remaining -= content.length;
    files.push(
      contributionLocalFile(
        source,
        folder ? source.slice(folder.length + 1) : path.posix.basename(source),
        content,
        executable,
      ),
    );
  }
  return { files, excluded: automatic.sort() };
}
