import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { applyEdits, modify, parseTree, type Node, type ParseError } from 'jsonc-parser';

import { acquireOperationLock } from '../installations/lock.js';
import { isWithin } from '../resources/content.js';
import { CatalogError } from '../resources/model.js';
import { githubMarketplaceRepository } from './repository.js';

const settingsPath = '.github/copilot/settings.json';
const relatedPaths = ['.github/copilot/settings.local.json', '.claude/settings.json', '.claude/settings.local.json'];
const maxBytes = 1024 * 1024;

function projectRoot(cwd: string): string {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  try {
    const directory = path.resolve(cwd);
    const realDirectory = fs.realpathSync.native(directory);
    const root = fs.realpathSync.native(
      execFileSync('git', ['-C', directory, 'rev-parse', '--show-toplevel'], {
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 5000,
      }).replace(/\r?\n$/, ''),
    );
    if (isWithin(realDirectory, root)) return root;
  } catch {
    // Project activation is only defined inside a Git working tree.
  }
  throw new CatalogError('Copilot Project scope requires a Git working tree.', 'INVALID_TARGET');
}

function inspectPath(root: string, relative: string, createDirectories = false): fs.Stats | undefined {
  const parts = relative.split('/');
  let current = root;
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    const final = index === parts.length - 1;
    let stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!stat && !final && createDirectories) {
      try {
        fs.mkdirSync(current);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
      stat = fs.lstatSync(current);
    }
    if (!stat) return undefined;
    if (stat.isSymbolicLink() || (final ? !stat.isFile() : !stat.isDirectory()))
      throw new CatalogError(
        `Copilot settings path is blocked by a symbolic link or unexpected file type: ${current}`,
        'INVALID_TARGET',
      );
    if (final) return stat;
  }
  return undefined;
}

function readSettings(root: string, relative: string) {
  const stat = inspectPath(root, relative);
  const file = path.join(root, relative);
  if (!stat) return { text: undefined, tree: undefined, mode: 0o644 };
  if (stat.size > maxBytes) throw new CatalogError(`Copilot settings file is too large: ${file}`, 'INVALID_ARGUMENT');
  const text = fs.readFileSync(file, 'utf8');
  const errors: ParseError[] = [];
  const tree = parseTree(text, errors, { allowTrailingComma: true });
  if (errors.length || tree?.type !== 'object')
    throw new CatalogError(`Expected a JSON or JSONC object in ${file}. Kitia did not change it.`, 'INVALID_ARGUMENT');
  return { text, tree, mode: stat.mode & 0o777 };
}

function setting(
  node: Node | undefined,
  key: string,
  kind: Node['type'],
  file: string,
  ignoreCase = false,
): Node | undefined {
  if (!node) return undefined;
  const matches = node.children?.filter(({ children }) => {
    const name: string | undefined = children?.[0]?.value;
    return ignoreCase ? name?.toLowerCase() === key.toLowerCase() : name === key;
  });
  if (!matches?.length) return undefined;
  const [name, value] = matches[0].children ?? [];
  if (matches.length !== 1 || name?.value !== key || value?.type !== kind)
    throw new CatalogError(
      `Conflicting or invalid '${key}' setting in ${file}. Kitia did not change it.`,
      'INVALID_ARGUMENT',
    );
  return value;
}

function checkedProjectSettings(root: string, id: string, marketplace: string, repository: string) {
  const project = readSettings(root, settingsPath);
  let addMarketplace = true;
  let enabled = false;
  for (const [file, current] of [
    [settingsPath, project] as const,
    ...relatedPaths.map((file) => [file, readSettings(root, file)] as const),
  ]) {
    const activations = setting(current.tree, 'enabledPlugins', 'object', file);
    const plugin = setting(activations, id, 'boolean', file, true);
    const sources = setting(current.tree, 'extraKnownMarketplaces', 'object', file);
    const entry = setting(sources, marketplace, 'object', file, true);
    if (entry) {
      const source = setting(entry, 'source', 'object', file);
      const kind = setting(source, 'source', 'string', file)?.value;
      const location =
        kind === 'github'
          ? setting(source, 'repo', 'string', file)?.value
          : kind === 'git'
            ? setting(source, 'url', 'string', file)?.value
            : undefined;
      if (
        typeof location !== 'string' ||
        githubMarketplaceRepository(location)?.toLowerCase() !== repository.toLowerCase() ||
        source?.children?.some(({ children }) => !['source', 'repo', 'url'].includes(children?.[0]?.value))
      )
        throw new CatalogError(
          `Copilot marketplace ${marketplace} in ${file} points to a different or pinned source.`,
          'INVALID_ARGUMENT',
        );
      if (file === settingsPath) addMarketplace = false;
    }
    if (file === settingsPath) enabled = plugin?.value === true;
    else if (plugin?.value === false)
      throw new CatalogError(
        `${file} explicitly disables ${id}. Remove that override before adding project activation.`,
        'INVALID_ARGUMENT',
      );
  }
  const original = project.text ?? '{}\n';
  const indent = /^([ \t]+)"/m.exec(original)?.[1];
  const format = {
    formattingOptions: {
      insertSpaces: !indent?.startsWith('\t'),
      tabSize: indent?.length ?? 2,
      eol: original.includes('\r\n') ? '\r\n' : '\n',
    },
  };
  let text = original;
  if (addMarketplace)
    text = applyEdits(
      text,
      modify(text, ['extraKnownMarketplaces', marketplace], { source: { source: 'github', repo: repository } }, format),
    );
  if (!enabled) text = applyEdits(text, modify(text, ['enabledPlugins', id], true, format));
  return { ...project, updated: text, addMarketplace, enabled };
}

export function prepareCopilotProjectActivation(cwd: string, id: string, marketplace: string, repository: string) {
  const root = projectRoot(cwd);
  const file = path.join(root, settingsPath);
  const reviewed = checkedProjectSettings(root, id, marketplace, repository);
  return {
    file,
    addMarketplace: reviewed.addMarketplace,
    alreadyConfigured: reviewed.enabled && !reviewed.addMarketplace,
    apply() {
      if (projectRoot(cwd) !== root)
        throw new CatalogError('The Git project changed. Review Copilot activation again.', 'STALE_SOURCE');
      const release = acquireOperationLock(root);
      try {
        function requireReviewed() {
          const current = checkedProjectSettings(root, id, marketplace, repository);
          if (current.text !== reviewed.text || current.mode !== reviewed.mode)
            throw new CatalogError('Copilot project settings changed. Review the activation again.', 'STALE_SOURCE');
        }
        requireReviewed();
        if (reviewed.updated === reviewed.text) return;
        inspectPath(root, settingsPath, true);
        const temporary = fs.mkdtempSync(path.join(path.dirname(file), '.kitia-copilot-'));
        try {
          const staged = path.join(temporary, 'settings.json');
          fs.writeFileSync(staged, reviewed.updated, { flag: 'wx', mode: reviewed.mode });
          requireReviewed();
          if (!isWithin(fs.realpathSync(temporary), root))
            throw new CatalogError('Copilot settings directory changed during activation.', 'STALE_SOURCE');
          fs.renameSync(staged, file);
        } finally {
          // Remove only the staging files created for this write.
          if (
            fs.lstatSync(temporary, { throwIfNoEntry: false })?.isDirectory() &&
            isWithin(fs.realpathSync(temporary), root)
          )
            fs.rmSync(temporary, { recursive: true, force: true });
        }
      } finally {
        release();
      }
    },
  };
}

export function readCopilotProjectDeclarations(cwd: string): string[] {
  let root: string;
  try {
    root = projectRoot(cwd);
  } catch {
    return [];
  }
  const { tree } = readSettings(root, settingsPath);
  const activations = setting(tree, 'enabledPlugins', 'object', settingsPath);
  return (
    activations?.children?.flatMap(({ children }) =>
      children?.[1]?.type === 'boolean' && children[1].value === true ? [String(children[0].value)] : [],
    ) ?? []
  );
}
