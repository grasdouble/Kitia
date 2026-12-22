import { resolve } from 'node:path';

import { inspectInstalledResource } from '@grasdouble/kitia-application/source-inspection';
import { resolveInventoryRoot } from '@grasdouble/kitia-node-adapters/inventory';
import { createSourceInspection } from '@grasdouble/kitia-node-adapters/source-inspection';

export const installedHelp = `Usage: kitia inspect <skill|agent|instruction> <entry-path> [--scope <project|user>] [--target <dir>] [--file <path>]

Audit one installed copy and list its files. Select one listed file with --file to show its contents.
Paths are relative to the selected root and use forward slashes; a skill entry ends in /SKILL.md.
Project is the default scope. User scope uses the home directory and does not accept --target.
Instructions are Project-only. Use preview for catalog source or plugin list for installed plugins.
Exit status: 0 clean, 2 audit findings or incomplete coverage, 1 invalid argument or inspection failure.
`;

const optionNames = new Set(['--scope', '--target', '--file']);
const kinds = new Set(['skill', 'agent', 'instruction']);

function parseOptions(args) {
  const options = new Map();
  for (let index = 0; index < args.length; index += 2) {
    const option = args[index];
    const value = args[index + 1];
    if (!optionNames.has(option)) throw new Error(`Unknown option: ${option}`);
    if (options.has(option)) throw new Error(`Duplicate option: ${option}`);
    if (!value || value.startsWith('--')) throw new Error(`${option} requires a value`);
    options.set(option, value);
  }
  return options;
}

function invalidSegment(segment) {
  return !segment || segment === '.' || segment === '..';
}

function validateRelativePath(path) {
  if (/[\\:\p{Cc}]/u.test(path) || path.split('/').some(invalidSegment)) {
    throw new Error('Expected a safe root-relative path using forward slashes');
  }
}

function installedCopy(kind, entryPath) {
  if (!kinds.has(kind)) throw new Error('Invalid kind: expected skill, agent, or instruction');
  if (!entryPath || entryPath.startsWith('--')) throw new Error('An entry path is required');
  validateRelativePath(entryPath);
  if (kind === 'skill') {
    if (!entryPath.endsWith('/SKILL.md')) throw new Error('A skill entry must be <directory>/SKILL.md');
    return { kind, path: entryPath.slice(0, -'/SKILL.md'.length), localEntry: entryPath };
  }
  if (!/\.md$/i.test(entryPath)) throw new Error('The entry must be a Markdown file');
  return { kind, localEntry: entryPath };
}

function inspectionRoot(scope, target, roots) {
  if (scope !== 'project' && scope !== 'user') throw new Error('--scope must be project or user');
  if (scope === 'user' && target) throw new Error('--target cannot be used with User scope');
  const root = resolveInventoryRoot(scope, roots);
  return target ? resolve(root, target) : root;
}

function escapedControl(character) {
  return `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`;
}

export function terminalLine(text) {
  return text.replace(/\p{Cc}/gu, escapedControl);
}

function terminalSource(text) {
  return text.replaceAll('\r\n', '\n').replace(/[^\P{Cc}\t\n]/gu, escapedControl);
}

function findingLine({ code, path, reason }) {
  return `Finding ${code}${path ? ` (${terminalLine(path)})` : ''}${reason ? `: ${terminalLine(reason)}` : ''}`;
}

function formatReport({ files, audit }, selected) {
  const lines = [
    `Audit: ${audit.complete ? 'complete' : 'incomplete'} (${audit.analyzed}/${audit.discovered} files analyzed)`,
    ...audit.findings.map(findingLine),
    ...audit.skipped.map(({ path, reason }) => `Skipped ${terminalLine(path)}: ${terminalLine(reason)}`),
    'Files:',
    ...files.map(({ path }) => `  ${terminalLine(path)}`),
  ];
  if (selected) lines.push('', `--- ${terminalLine(selected.path)} ---`, terminalSource(selected.contents));
  return `${lines.join('\n')}\n`;
}

export async function inspectInstalledCommand([kind, entryPath, ...args], { cwd, home, stdout }) {
  const resource = installedCopy(kind, entryPath);
  const options = parseOptions(args);
  const scope = options.get('--scope') ?? 'project';
  const root = inspectionRoot(scope, options.get('--target'), { cwd, home });
  const path = options.get('--file');
  if (path) validateRelativePath(path);
  const result = await inspectInstalledResource(resource, {
    scope,
    root,
    sourceInspection: createSourceInspection({}),
  });
  const selected = path && result.files.find((file) => file.path === path);
  if (path && !selected) throw new Error(`--file is not in the inspected copy: ${path}`);
  stdout.write(formatReport(result, selected));
  return result.audit.complete && result.audit.findings.length === 0 ? 0 : 2;
}
