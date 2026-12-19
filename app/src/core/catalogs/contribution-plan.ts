import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { containsContributionSecret } from '../inventory/contribution-files.js';
import type { FileFingerprint } from '../inventory/model.js';
import { frontmatterParts, parseInstruction, renderInstruction } from '../resources/frontmatter.js';
import { CatalogError, type ResourceKind } from '../resources/model.js';
import { contributionGitEnvironment } from './contribution-github.js';
import { BASIC_DISCOVERY_ROOTS, createSourceIndex } from './discovery.js';
import type { SourceConfiguration } from './model.js';

export type PreviousBlob = { sha: string; mode: '100644' | '100755' };
type ProposedFile = { path: string; content: Buffer; executable: boolean; previous?: PreviousBlob; deleted?: boolean };
export type InstalledContributionFile = ProposedFile & {
  source: string;
  text: string | null;
  secret: boolean;
  expected?: FileFingerprint;
  originalBlob?: PreviousBlob;
};
export type StagedContribution = { id: string; baseTree: string; tree: string };

function gitOptions(checkout: string) {
  return {
    cwd: checkout,
    env: contributionGitEnvironment(path.join(checkout, '.git')),
    timeout: 15_000,
    stdio: 'pipe' as const,
    maxBuffer: 8 * 1024 * 1024,
  };
}

function stageTree(checkout: string, files: ProposedFile[]) {
  const options = { ...gitOptions(checkout), encoding: 'utf8' as const };
  const baseTree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], options).trim();
  const entries = files.map((file) => {
    if (file.deleted) return `0 ${'0'.repeat(40)}\t${file.path}\0`;
    const sha = execFileSync('git', ['hash-object', '-w', '--stdin'], { ...options, input: file.content }).trim();
    return `${file.executable ? '100755' : '100644'} ${sha}\t${file.path}\0`;
  });
  execFileSync('git', ['update-index', '-z', '--index-info'], { ...options, input: entries.join('') });
  const tree = execFileSync('git', ['write-tree'], options).trim();
  return { baseTree, tree };
}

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

  return { id, ...stageTree(checkout, files) };
}

export function createInstalledContributionPlanner(checkout: string) {
  const options = gitOptions(checkout);
  const entries = new Map<string, { previous: PreviousBlob; upstream: Buffer } | null>();
  function upstreamFile(file: string) {
    const cached = entries.get(file);
    if (cached !== undefined) return cached;
    const listed = catalogPath(checkout, file)?.isFile()
      ? execFileSync('git', ['--literal-pathspecs', 'ls-tree', '-z', 'HEAD', '--', file], options).toString('utf8')
      : '';
    const match = /^(100644|100755) blob ([a-f0-9]{40})\t/.exec(listed);
    const entry = match
      ? {
          previous: { mode: match[1] as PreviousBlob['mode'], sha: match[2] },
          upstream: execFileSync('git', ['cat-file', 'blob', match[2]], options),
        }
      : null;
    entries.set(file, entry);
    return entry;
  }

  return async function installedContributionFiles(
    selection: { kind: ResourceKind; copy: string; instructionScope?: 'applyTo' | 'paths' },
    local: InstalledContributionFile[],
    sourceEntryIsCurrent: (blob: string, file: InstalledContributionFile) => Promise<boolean>,
  ) {
    const { kind, copy, instructionScope } = selection;
    const changed: InstalledContributionFile[] = [];
    for (const file of local) {
      const upstreamChanged = () =>
        new CatalogError(
          `The installed baseline does not match ${file.path} on the catalog default branch. Back up your edits, reinstall or update from the current catalog, then reapply them.`,
        );
      if (!file.expected && file.originalBlob) {
        const entry = upstreamFile(file.path);
        const { sha, mode } = file.originalBlob;
        const executable = process.platform === 'win32' ? mode === '100755' : file.executable;
        if (!file.deleted && entry?.upstream.equals(file.content) && executable === (entry.previous.mode === '100755'))
          continue;
        if (sha !== entry?.previous.sha || mode !== entry.previous.mode) throw upstreamChanged();
        changed.push({ ...file, executable, previous: entry.previous });
        continue;
      }
      if (!file.expected) {
        if (catalogPath(checkout, file.path))
          throw new CatalogError(`The catalog already contains ${file.path}. Rename the local addition or exclude it.`);
        changed.push(file);
        continue;
      }
      const entry = upstreamFile(file.path);
      if (!entry) throw upstreamChanged();
      const { previous, upstream } = entry;
      const upstreamExecutable = previous.mode === '100755';
      const executable =
        process.platform === 'win32' || file.executable === file.expected.executable
          ? upstreamExecutable
          : file.executable;
      let { content, text, secret } = file;
      const skillEntry = kind === 'skill' && file.source === copy;
      if (skillEntry) {
        if (!file.deleted) {
          const upstreamText = upstream.toString('utf8');
          const original = frontmatterParts(upstreamText, file.path);
          let installed;
          try {
            const localText = text ?? (secret ? new TextDecoder('utf-8', { fatal: true }).decode(content) : null);
            if (localText === null) throw new CatalogError('The installed SKILL.md must be UTF-8 text.');
            installed = frontmatterParts(localText, file.source);
          } catch (error) {
            if (!secret) throw error;
            changed.push({ ...file, previous });
            continue;
          }
          for (const key of [
            'github-owner',
            'github-repo',
            'github-repo-id',
            'github-ref',
            'github-sha',
            'github-tree-sha',
            'github-pinned',
            'github-path',
            'local-path',
          ]) {
            installed.document.deleteIn(['metadata', key]);
            const old = original.document.getIn(['metadata', key], true);
            if (old !== undefined) installed.document.setIn(['metadata', key], old);
          }
          const metadata = installed.document.get('metadata');
          if (
            metadata &&
            typeof metadata === 'object' &&
            'items' in metadata &&
            Array.isArray(metadata.items) &&
            !metadata.items.length &&
            !original.values.has('metadata')
          )
            installed.document.delete('metadata');
          const installedValues = installed.document.toJS({ maxAliasCount: 20, mapAsMap: true });
          const sameHeader = isDeepStrictEqual(installedValues, original.values);
          // gh removes leading blank lines and ensures a final newline when injecting its metadata.
          const ghBody = original.body.replace(/^[\r\n]+/, '').replace(/([^\n])$/, '$1\n');
          const body = installed.body === ghBody ? original.body : installed.body;
          if (sameHeader) text = upstreamText.slice(0, upstreamText.length - original.body.length) + body;
          else text = `---\n${installed.document.toString()}---\n${body}`;
          content = Buffer.from(text);
          secret = containsContributionSecret(text);
        }
        if (!file.deleted && content.equals(upstream) && executable === upstreamExecutable && !secret) continue;
        if (
          (process.platform !== 'win32' && upstreamExecutable !== file.expected.executable) ||
          !(await sourceEntryIsCurrent(previous.sha, file))
        )
          throw upstreamChanged();
      } else {
        const original = instructionScope ? parseInstruction(upstream, file.path) : undefined;
        const installedBaseline =
          original && instructionScope ? renderInstruction(original, instructionScope) : upstream;
        if (
          createHash('sha256').update(installedBaseline).digest('hex') !== file.expected.sha256 ||
          (kind === 'skill' && process.platform !== 'win32' && upstreamExecutable !== file.expected.executable) ||
          (file.originalBlob && (file.originalBlob.sha !== previous.sha || file.originalBlob.mode !== previous.mode)) ||
          (kind === 'instruction' && file.deleted && !(await sourceEntryIsCurrent(previous.sha, file)))
        )
          throw upstreamChanged();
        if (original && instructionScope && !file.deleted && !secret) {
          const installed = parseInstruction(content, file.source);
          if (!installed.values.has(instructionScope) || installed.values.size !== 1)
            throw new CatalogError(
              `Keep the native ${instructionScope} field as the only frontmatter in ${file.source}.`,
            );
          const body = installed.body.replace(/^\r?\n/, '');
          const native = parseInstruction(installedBaseline, file.source);
          const scopeChanged = !isDeepStrictEqual(installed.applyTo, native.applyTo);
          if (scopeChanged && instructionScope === 'applyTo')
            throw new CatalogError(
              'Copilot instruction scope edits cannot be mapped unambiguously. Edit the Claude copy to propose a scope change.',
            );
          const upstreamText = upstream.toString('utf8');
          if (scopeChanged) {
            const key = ['apply_to', 'applyTo', 'paths'].find((name) => original.values.has(name)) ?? 'apply_to';
            if (/^\s*---\s*(?:\r?\n|$)/.test(upstreamText)) {
              const formatted = frontmatterParts(upstreamText, file.path, true);
              formatted.document.set(key, installed.applyTo);
              text = `---\n${formatted.document.toString()}---\n${body}`;
            } else text = `---\napply_to: ${JSON.stringify(installed.applyTo)}\n---\n${body}`;
          } else text = upstreamText.slice(0, upstreamText.length - original.body.length) + body;
          content = Buffer.from(text);
        }
      }
      if (!file.deleted && content.equals(upstream) && executable === upstreamExecutable && !secret) continue;
      secret ||= text !== null && containsContributionSecret(text);
      changed.push({ ...file, content, text: secret ? null : text, secret, executable, previous });
    }
    return changed;
  };
}

export function stageInstalledContribution(
  checkout: string,
  source: SourceConfiguration,
  kind: ResourceKind,
  id: string,
  root: string,
  files: ProposedFile[],
  baseCommit: string,
) {
  const before = createSourceIndex(source.repository, source.name, checkout, source);
  if (before.source_ref !== baseCommit)
    throw new CatalogError('The catalog base changed. Review again.', 'STALE_SOURCE');
  if (!before.resources.some((item) => item.source_path === root && item.kind === kind && item.id === id)) {
    throw new CatalogError(
      `The source catalog no longer discovers ${kind}:${id} at ${root}. Restore its original catalog mapping before contributing.`,
    );
  }
  const entry = kind === 'skill' ? `${root}/SKILL.md` : root;
  const deletingArtifact = files.some((file) => file.path === entry && file.deleted);
  for (const file of files) {
    const absolute = path.join(checkout, file.path);
    if (file.previous) fs.unlinkSync(absolute);
    if (file.deleted) continue;
    if (!file.previous) fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, file.content, { flag: 'wx', mode: file.executable ? 0o755 : 0o644 });
  }
  const remaining = deletingArtifact
    ? {
        ...source,
        entries: source.entries.filter(
          (mapping) => mapping.kind !== kind || (mapping.path !== root && mapping.path !== entry),
        ),
      }
    : source;
  const after = createSourceIndex(source.repository, source.name, checkout, remaining);
  const identity = (index: typeof before, omit = false) =>
    index.resources
      .filter((item) => !omit || item.kind !== kind || item.id !== id || item.source_path !== root)
      .map(({ id, kind, source_path }) => `${kind}:${id}:${source_path}`)
      .sort();
  if (!isDeepStrictEqual(identity(before, deletingArtifact), identity(after))) {
    throw new CatalogError(
      'The proposal changes which other artifacts the catalog discovers. Exclude files that define separate artifacts.',
    );
  }
  return { id, ...stageContributionPatch(checkout, files) };
}

export function stageContributionPatch(checkout: string, files: ProposedFile[]) {
  const staged = stageTree(checkout, files);
  const patches = new Map<string, string>();
  for (const file of files) {
    const diff = execFileSync(
      'git',
      [
        '--literal-pathspecs',
        'diff',
        '--cached',
        '--no-ext-diff',
        '--no-textconv',
        '--no-color',
        '--no-renames',
        '--no-relative',
        '--unified=2',
        '--',
        file.path,
      ],
      { ...gitOptions(checkout), encoding: 'utf8' },
    );
    patches.set(file.path, diff);
  }
  return { ...staged, patches };
}
