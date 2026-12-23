import { execFile } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { promisify } from 'node:util';

import { prepareContributionProposal, submitContributionProposal } from '@grasdouble/kitia-application/contributions';
import { createContributionAdapter, createContributionResolver } from '@grasdouble/kitia-node-adapters/contributions';

import { invalidArgument, parseOptions } from '../command-line/options.js';
import { terminalLine } from '../source-inspection/installed.js';

const STANDALONE_KINDS = new Set(['skill', 'agent', 'instruction']);
function hasUnsafePathCharacter(value) {
  for (const character of value) {
    const code = character.codePointAt(0);
    if (character === ':' || code < 32 || (code >= 127 && code <= 159)) return true;
  }
  return false;
}

const SAFE_PATH = (value) =>
  typeof value === 'string' &&
  value.length > 0 &&
  !isAbsolute(value) &&
  !value.includes('\\') &&
  !hasUnsafePathCharacter(value) &&
  !value.startsWith('/') &&
  value.split('/').every((part) => part && part !== '.' && part !== '..');

const exec = promisify(execFile);

function githubRunner(ctx) {
  if (typeof ctx.runGithubCommand === 'function') return (args) => ctx.runGithubCommand(args);
  return async (args) => {
    const { stdout = '', stderr = '' } = await exec('gh', args, {
      cwd: ctx.cwd,
      env: ctx.env ?? process.env,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    });
    return { stdout: stdout.trim(), stderr: stderr.trim() };
  };
}

function terminalText(value) {
  return String(value)
    .split(/\r\n|\n|\r/)
    .map((line) => terminalLine(line))
    .join('\n');
}

function reviewHeaderLines(proposal, review) {
  return [
    `Proposal: ${terminalText(proposal.title)}`,
    `Repository: ${terminalText(review.repositoryName ?? review.repository)}`,
    `Base: ${terminalText(review.baseBranch)} @ ${terminalText(review.base)}`,
    ...(review.pushRepositoryName ? [`Push repository: ${terminalText(review.pushRepositoryName)}`] : []),
    ...(review.plannedFork ? ['A personal fork is planned for publication.'] : []),
    'Files:',
  ];
}

function reviewFileLines(file) {
  const header = `  ${terminalText(file.change)} ${terminalText(file.path)}`;
  if (file.text !== undefined && file.text !== null)
    return [
      header,
      ...terminalText(file.text)
        .split('\n')
        .map((line) => `    ${line}`),
    ];
  if (file.digest) return [header, `    ${file.size ?? 0} bytes; SHA-256 ${terminalText(file.digest)}`];
  return [header];
}

function renderReview(proposal) {
  const lines = reviewHeaderLines(proposal, proposal.review);
  for (const file of proposal.review.files) lines.push(...reviewFileLines(file));
  if (proposal.body) lines.push('', terminalText(proposal.body));
  return `${lines.join('\n')}\n`;
}

function reportError(stderr, error) {
  stderr.write(`kitia: ${terminalText(error.message)}\n`);
  return 1;
}

function contributionPorts(resolveRequest, runGithub, initialContext) {
  let firstContext = initialContext;
  return createContributionAdapter({
    resolveRequest: async (currentRequest) => {
      if (!firstContext) return resolveRequest(currentRequest);
      const current = firstContext;
      firstContext = null;
      return current;
    },
    runGithubCommand: runGithub,
  });
}

async function confirmContribution(ctx) {
  if (typeof ctx.confirm !== 'function') throw new Error('Submission requires an interactive confirmation');
  return (await ctx.confirm('Submit this reviewed contribution as a pull request?')) === true;
}

function reportSubmission(result, ctx) {
  if (result.submitted) {
    ctx.stdout.write(`Pull request: ${terminalText(result.pullRequest.url)}\n`);
    return;
  }
  if (result.reason === 'stale-review') throw new Error('The review is stale; review the contribution again');
  if (result.reason !== 'preview-only') throw new Error(`Contribution was not submitted: ${result.reason}`);
}

async function runProposal(request, resolveRequest, options, ctx, runGithub, initialContext) {
  const ports = contributionPorts(resolveRequest, runGithub, initialContext);
  const proposal = await prepareContributionProposal(request, ports, {
    title: options.title,
    body: options.body,
    previewOnly: options['preview-only'] === true,
  });
  ctx.stdout.write(renderReview(proposal));
  if (proposal.previewOnly || !(await confirmContribution(ctx))) return 0;
  const result = await submitContributionProposal(proposal, ports, { confirmed: true });
  reportSubmission(result, ctx);
  return 0;
}

const STANDALONE_OPTIONS = {
  scope: 'value',
  target: 'value',
  catalog: 'value',
  copy: 'value',
  destination: 'value',
  exclude: 'repeat',
  installed: 'flag',
  'preview-only': 'flag',
  title: 'value',
  body: 'value',
};
const PLUGIN_OPTIONS = {
  client: 'value',
  marketplace: 'value',
  destination: 'value',
  plugin: 'value',
  title: 'value',
  body: 'value',
  'preview-only': 'flag',
};

function assertStandalonePositionals(kind, id, extra) {
  if (!STANDALONE_KINDS.has(kind) || !SAFE_PATH(id) || extra.length) {
    throw invalidArgument('Usage: kitia contribute <skill|agent|instruction> <id> [options]');
  }
}

function assertStandaloneScope(kind, options) {
  if (options.scope !== undefined && !['project', 'user'].includes(options.scope))
    throw invalidArgument('--scope must be project or user');
  if (kind === 'instruction' && options.scope === 'user') throw invalidArgument('Instructions are Project-only');
}

function assertStandaloneSelectors(options) {
  if (options.target && options.scope === 'user')
    throw invalidArgument('--target cannot be combined with --scope user');
  if (options.installed && options.destination)
    throw invalidArgument('--destination cannot override an installed resource path');
}

function assertStandaloneExclusions(kind, options) {
  if (options.installed && options.exclude?.length) throw invalidArgument('--exclude cannot be used with --installed');
  if (options.installed) return;
  if (options.exclude?.some((path) => !SAFE_PATH(path)))
    throw invalidArgument('--exclude paths must be safe paths relative to the selected skill');
  if (options.exclude?.length && kind !== 'skill') throw invalidArgument('--exclude is only supported for skills');
}

function parseStandaloneArguments(args) {
  const { positionals, options } = parseOptions(args, STANDALONE_OPTIONS);
  const [kind, id, ...extra] = positionals;
  assertStandalonePositionals(kind, id, extra);
  assertStandaloneScope(kind, options);
  assertStandaloneSelectors(options);
  assertStandaloneExclusions(kind, options);
  const request = {
    kind,
    id,
    scope: options.scope ?? 'project',
    mode: options.installed ? 'installed' : 'unmanaged',
    ...(options.exclude ? { exclude: options.exclude } : {}),
  };
  return { request, options };
}

function commandContext(context) {
  return { cwd: process.cwd(), home: process.env.HOME, stdout: process.stdout, stderr: process.stderr, ...context };
}

async function runStandaloneContribution(args, ctx) {
  const { request, options } = parseStandaloneArguments(args);
  const runGithub = githubRunner(ctx);
  const resolver = createContributionResolver(ctx);
  const initialContext = request.mode === 'installed' ? await resolver.resolveStandalone(request, options) : undefined;
  return runProposal(
    request,
    () => resolver.resolveStandalone(request, options),
    options,
    ctx,
    runGithub,
    initialContext,
  );
}

export async function runContributionArgv(args, context = {}) {
  const ctx = commandContext(context);
  try {
    return await runStandaloneContribution(args, ctx);
  } catch (error) {
    return reportError(ctx.stderr, error);
  }
}

function parsePluginArguments(args) {
  const { positionals, options } = parseOptions(args, PLUGIN_OPTIONS);
  const [action, directory, ...extra] = positionals;
  if (!['add', 'update'].includes(action) || extra.length) {
    throw invalidArgument('Usage: kitia plugin contribute <add|update> <directory> [options]');
  }
  return { action, directory, options };
}

async function currentPluginContext(action, directory, options, resolver, original) {
  const current = await resolver.resolvePlugin(action, directory, options);
  if (JSON.stringify(current.request) !== JSON.stringify(original.request))
    throw new Error('Contribution identity changed; review it again');
  return current.context;
}

async function runPluginContribution(args, ctx) {
  const { action, directory, options } = parsePluginArguments(args);
  const runGithub = githubRunner(ctx);
  const resolver = createContributionResolver(ctx);
  const resolved = await resolver.resolvePlugin(action, directory, options);
  const resolveCurrent = () => currentPluginContext(action, directory, options, resolver, resolved);
  return runProposal(resolved.request, resolveCurrent, options, ctx, runGithub, resolved.context);
}

export async function runPluginContributionArgv(args, context = {}) {
  const ctx = commandContext(context);
  try {
    return await runPluginContribution(args, ctx);
  } catch (error) {
    return reportError(ctx.stderr, error);
  }
}
