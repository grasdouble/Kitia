import { execFileSync } from 'node:child_process';

import { auditTextResources, type AuditFinding } from '../inspection/audit.js';
import type { PreviewFile, PreviewTreeEntry } from '../inspection/model.js';
import { CatalogError } from '../resources/model.js';
import type { CatalogPlugin } from './model.js';

const MAX_TREE_BYTES = 2 * 1024 * 1024;
const MAX_FILE_BYTES = 256 * 1024;
const MAX_TOTAL_BYTES = 2 * 1024 * 1024;
const MAX_FILES = 128;
const MAX_ENTRIES = 2000;
const text = new TextDecoder('utf-8', { fatal: true });
const manifest =
  /^(?:package\.json|(?:\.(?:claude-plugin|plugin|omp-plugin)|\.github\/plugin)\/plugin\.json|plugin\.json)$/i;
const declarationRules = [
  ['plugin-hooks', /"hooks"\s*:/, 'Declares hooks that the native client can run.'],
  ['plugin-servers', /"(?:mcpServers|lspServers|dapAdapters)"\s*:/, 'Declares a server or adapter configuration.'],
  [
    'plugin-dependencies',
    /"(?:dependencies|optionalDependencies|peerDependencies|devDependencies)"\s*:/,
    'Declares package dependencies; dependencies were not fetched or audited.',
  ],
  ['plugin-scripts', /"(?:scripts|extensions)"\s*:/, 'Declares scripts or extensions; none were executed.'],
] as const;

function findCapabilities(file: PreviewFile, executable: boolean): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const add = (code: string, message: string, line = 1) =>
    findings.push({ code, message, line, severity: 'warning', path: file.path });
  if (
    executable ||
    /\.(?:sh|bash|zsh|ps1|cmd|bat|py|rb|js|mjs|cjs|ts|mts|cts|wasm)$/i.test(file.path) ||
    file.content.startsWith('#!')
  )
    add('plugin-code', 'Contains executable code or a script; it was not run.');
  if (/(?:^|\/)hooks(?:\/|\.json$)/i.test(file.path))
    add('plugin-hooks', 'Contains a hook configuration or hook file.');
  if (/(?:^|\/)\.?(?:mcp|lsp|dap)\.(?:json|ya?ml)$/i.test(file.path))
    add('plugin-servers', 'Contains a server or adapter configuration.');
  if (manifest.test(file.path)) {
    const lines = file.content.split('\n');
    for (const [code, pattern, message] of declarationRules) {
      const index = lines.findIndex((line) => pattern.test(line));
      if (index >= 0) add(code, message, index + 1);
    }
  }
  return findings;
}

export function inspectPluginTree(directory: string, plugin: CatalogPlugin, env: NodeJS.ProcessEnv, audit: boolean) {
  const git = (args: string[], maxBuffer: number, input?: string) =>
    execFileSync('git', ['-C', directory, ...args], {
      env,
      timeout: 15_000,
      maxBuffer,
      input,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  const fail = () =>
    new CatalogError(
      'Cannot verify the pinned plugin tree. Refresh the catalog and verify access to its repository.',
      'STALE_SOURCE',
    );
  const treeEntries: PreviewTreeEntry[] = [];
  const candidates: { path: string; sha: string; size: number; executable: boolean }[] = [];
  const skipped: { path: string; reason: string }[] = [];
  const seen = new Set<string>();
  let bytes = 0;
  let discovered = 0;
  try {
    const pin = plugin.sourcePath === '.' ? plugin.ref : `${plugin.ref}:${plugin.sourcePath}`;
    const tree = text.decode(git(['ls-tree', '-r', '-t', '-l', '-z', pin], MAX_TREE_BYTES));
    for (const entry of tree.split('\0')) {
      if (!entry) continue;
      if (seen.size >= MAX_ENTRIES) {
        skipped.push({
          path: '.',
          reason: `tree exceeds the ${MAX_ENTRIES} entry limit; remaining entries are not shown`,
        });
        discovered++;
        break;
      }
      const match = /^(\d{6}) (blob|tree|commit) ([a-f0-9]{40}) +([\d]+|-)\t([\s\S]+)$/.exec(entry);
      if (!match) throw fail();
      const [, mode, kind, sha, rawSize, path] = match;
      if (
        seen.has(path) ||
        /[\\\x00-\x1f\x7f-\x9f]/.test(path) ||
        path.split('/').some((part) => !part || part === '.' || part === '..')
      )
        throw fail();
      seen.add(path);
      treeEntries.push({ path, type: kind === 'tree' ? 'directory' : 'file' });
      if (kind === 'tree') continue;
      discovered++;
      const size = Number(rawSize);
      const reason =
        kind !== 'blob' || (mode !== '100644' && mode !== '100755')
          ? 'is a symbolic link, submodule, or unsupported Git entry'
          : size > MAX_FILE_BYTES
            ? `exceeds the ${MAX_FILE_BYTES} byte per-file preview limit`
            : candidates.length >= MAX_FILES || bytes + size > MAX_TOTAL_BYTES
              ? 'exceeds the package preview limit'
              : undefined;
      if (reason) skipped.push({ path, reason });
      else {
        bytes += size;
        candidates.push({ path, sha, size, executable: mode === '100755' });
      }
    }
    if (!discovered) throw fail();
    const files: PreviewFile[] = [];
    const findings: AuditFinding[] = [];
    if (candidates.length) {
      const result = git(
        ['cat-file', '--batch'],
        bytes + candidates.length * 128,
        candidates.map(({ sha }) => `${sha}\n`).join(''),
      );
      let offset = 0;
      for (const { path, sha, size, executable } of candidates) {
        const end = result.indexOf(10, offset);
        if (end < 0 || result.toString('ascii', offset, end) !== `${sha} blob ${size}` || result[end + 1 + size] !== 10)
          throw fail();
        const content = result.subarray(end + 1, end + 1 + size);
        offset = end + 2 + size;
        let decoded: string;
        try {
          decoded = text.decode(content);
          if (decoded.includes('\0')) throw new Error('binary');
        } catch {
          skipped.push({ path, reason: 'is binary or is not valid UTF-8 text' });
          continue;
        }
        const file = { path, content: decoded };
        files.push(file);
        if (audit) findings.push(...findCapabilities(file, executable));
      }
      if (offset !== result.length) throw fail();
    }
    files.sort((left, right) => Number(manifest.test(right.path)) - Number(manifest.test(left.path)));
    const report = audit ? auditTextResources(files.map((file) => ({ ...file, kind: 'plugin' }))) : undefined;
    return {
      files,
      treeEntries,
      ...(report
        ? {
            audit: {
              findings: [...findings, ...report.findings],
              coverage: {
                discovered,
                analyzed: report.coverage.analyzed,
                skipped: [...skipped, ...report.coverage.skipped],
                complete: skipped.length === 0 && report.coverage.complete,
              },
            },
          }
        : {}),
    };
  } catch (error) {
    if (error instanceof CatalogError) throw error;
    throw fail();
  }
}
