import { resolve } from 'node:path';

import { diagnoseEnvironment } from '@grasdouble/kitia-application/diagnostics';
import {
  createCliEnvironmentInspector,
  createInstallationInspector,
  createStrictCatalogValidator,
  withCliTargetChecks,
} from '@grasdouble/kitia-node-adapters/diagnostics';

import { invalidArgument, parseOptions } from '../command-line/options.js';
import { writeJson } from '../command-line/output.js';
import { terminalLine } from '../source-inspection/installed.js';

const doctorFlags = { json: 'flag', network: 'flag', scope: 'value', target: 'value', 'non-interactive': 'flag' };
const validateFlags = { catalog: 'value' };

function diagnosticArgs(command, args) {
  const { options, positionals } = parseOptions(args, command === 'doctor' ? doctorFlags : validateFlags);
  if (positionals.length) throw invalidArgument(`Unexpected argument: ${positionals[0]}`);
  const { scope } = options;
  if (scope && scope !== 'project' && scope !== 'user') throw invalidArgument('--scope must be project or user');
  if (scope === 'user' && options.target) throw invalidArgument('--scope user cannot be combined with --target');
  return options;
}

function scopedDefinitions(catalog, definitions) {
  if (!catalog) return definitions;
  return {
    async list() {
      const selected = (await definitions.list()).filter(({ name }) => name.toUpperCase() === catalog.toUpperCase());
      if (!selected.length) throw invalidArgument(`Unknown catalog: ${catalog}`);
      return selected;
    },
  };
}

function sourceConfigCheck(catalogDefinitions) {
  return {
    async validateAll() {
      try {
        const sources = await catalogDefinitions.list();
        return [{ id: 'source-config', status: 'ok', message: `Loaded ${sources.length} configured source(s)` }];
      } catch (error) {
        return [{ id: 'source-config', status: 'error', message: error.message }];
      }
    },
  };
}

function buildPorts(command, options, target, ctx) {
  const { catalogDefinitions, env } = ctx;
  if (command === 'validate') {
    return {
      catalogs: createStrictCatalogValidator({
        ...ctx,
        catalogDefinitions: scopedDefinitions(options.catalog, catalogDefinitions),
      }),
    };
  }
  return {
    catalogs: sourceConfigCheck(catalogDefinitions),
    environment: createCliEnvironmentInspector({ env, catalogDefinitions }),
    installations: withCliTargetChecks(createInstallationInspector(), target),
  };
}

function outputChecks(report, stdout) {
  for (const { id, status, message } of report.checks)
    stdout.write(`${status.toUpperCase()} ${terminalLine(id)}: ${terminalLine(message)}\n`);
}

export async function runDiagnosticArgv(command, args, ctx) {
  const options = diagnosticArgs(command, args);
  const target = options.scope === 'user' ? ctx.home : resolve(ctx.cwd, options.target ?? '.');
  const request = { command, network: options.network, scope: options.scope, target };
  const report = await diagnoseEnvironment(request, buildPorts(command, options, target, ctx));
  if (!options.json) {
    outputChecks(report, ctx.stdout);
    return report.status === 'ok' ? 0 : 1;
  }
  // Completed doctor runs with failing checks are attention; exceptions use the host's error envelope.
  const status = report.status === 'ok' ? 'ok' : 'attention';
  if (!options.scope) delete report.target;
  writeJson(ctx.stdout, { ...report, status });
  return status === 'ok' ? 0 : 2;
}
