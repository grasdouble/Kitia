import { resolve } from 'node:path';

import { inspectInstalledCommand, installedHelp, terminalLine } from '../source-inspection/installed.js';
import { createCommandContext } from './context.js';
import { cliHelp } from './help.js';
import { invalidArgument } from './options.js';
import { createReport, errorDiagnostic, writeJson } from './output.js';
import { runRetainedCommand } from './retained.js';

function isHelp(args) {
  return args.length === 1 && (args[0] === '--help' || args[0] === '-h');
}

function print(stdout, text) {
  stdout.write(text);
  return 0;
}

function fail(stderr, message) {
  // Several problems, or what Git says, take a line each.
  const lines = message.trimEnd().split(/\r?\n/).map(terminalLine);
  stderr.write(`kitia: ${lines.join('\n')}\n`);
  return 1;
}

async function runInspection(args, options) {
  if (isHelp(args)) return print(options.stdout, installedHelp);
  try {
    return await inspectInstalledCommand(args, options);
  } catch (error) {
    return fail(options.stderr, error.message);
  }
}

function argumentValue(args, option) {
  const index = args.indexOf(option);
  return index < 0 ? undefined : args[index + 1];
}

function reportScope(args) {
  const scope = argumentValue(args, '--scope');
  return scope === 'project' || scope === 'user' ? scope : undefined;
}

function reportError(command, args, ctx, error) {
  if (!args.includes('--json')) return fail(ctx.stderr, error.message);
  const scope = reportScope(args);
  const target = scope === 'user' ? ctx.home : resolve(ctx.cwd, argumentValue(args, '--target') ?? '.');
  const report = createReport(command, { dryRun: args.includes('--dry-run'), scope, target });
  report.status = 'error';
  report.errors.push(errorDiagnostic(error));
  writeJson(ctx.stdout, report);
  return 1;
}

function validateSharedOptions(command, args) {
  if (args.some((arg) => arg === '--tool' || arg.startsWith('--tool='))) {
    throw invalidArgument(
      '--tool was removed; use --destination instead. ' +
        'For skills, --tool copilot used the shared .agents/skills directory: use --destination standard to keep it. ' +
        'Replace --tool both with --destination standard --destination claude for skills, ' +
        'or --destination copilot --destination claude for agents and instructions. ' +
        'Replace --tool claude with --destination claude.',
    );
  }
  if (command === 'install' || command === 'contribute' || (command === 'plugin' && args[0] === 'contribute')) return;
  if (args.some((arg) => arg === '--destination' || arg.startsWith('--destination='))) {
    throw invalidArgument('--destination is only supported for install and contribute');
  }
}

async function runCommand([command = 'dashboard', ...args], options) {
  const ctx = createCommandContext(options);
  try {
    validateSharedOptions(command, args);
    return await runRetainedCommand(command, args, ctx);
  } catch (error) {
    return reportError(command, args, ctx, error);
  }
}

export function runCli(args, options = {}) {
  const { version, cwd, home, stdout = process.stdout, stderr = process.stderr } = options;
  if (isHelp(args)) return print(stdout, cliHelp);
  if (args[0] === '--version') {
    if (args.length !== 1) return fail(stderr, '--version does not accept arguments');
    if (!version) return fail(stderr, 'Running Kitia version is unavailable');
    return print(stdout, `${version}\n`);
  }
  if (args[0] === 'inspect') return runInspection(args.slice(1), { cwd, home, stdout, stderr });
  if (args[0] === '--non-interactive') return runCommand(['dashboard', ...args], options);
  return runCommand(args, options);
}
