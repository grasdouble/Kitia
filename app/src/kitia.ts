#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

import manifest from '../package.json';
import { parseArguments } from './cli/arguments.js';
import { runCatalogPluginCommand, runCatalogPluginPreviewCommand, runPluginCommand } from './cli/plugins.js';
import type { CliReport } from './cli/report.js';
import { CLI_REPORT_SCHEMA_VERSION } from './cli/schema-versions.js';
import { acquireOperationLock } from './core/installations/lock.js';
import { readInstallState } from './core/inventory/inventory.js';
import { runDashboardCommand } from './tui/command.js';
import { runWebCommand } from './web/server/command.js';

function createReport(command: string, dryRun = false): CliReport {
  return {
    schema_version: CLI_REPORT_SCHEMA_VERSION,
    command,
    dry_run: dryRun,
    status: 'ok',
    resources: [],
    actions: [],
    warnings: [],
    messages: [],
    errors: [],
  };
}

async function main(args: string[] = process.argv.slice(2)): Promise<number> {
  let release: (() => void) | undefined;
  let report: CliReport | undefined;
  try {
    if (args[0] === 'plugin') return await runPluginCommand(args.slice(1));
    if ((args[0] === 'preview' || args[0] === 'versions') && args[1] === 'plugin')
      return await runCatalogPluginPreviewCommand(args.slice(2), args[0]);
    if (['install', 'update', 'uninstall', 'enable', 'disable'].includes(args[0]) && args[1] === 'plugin')
      return await runCatalogPluginCommand(args);
    const options = parseArguments(args);
    if (options.command === 'web') return await runWebCommand(!options.noOpen);
    if (options.command === 'dashboard') {
      return await runDashboardCommand({
        target: options.target!,
        nonInteractive: options.nonInteractive,
        sourceResources: options.sourceResources,
      });
    }

    const action = options.action || options.command;
    const pluginCheckJson = action === 'check' && options.pluginKind && options.json;
    if (options.json && !pluginCheckJson && ['check', 'doctor', 'install', 'update', 'uninstall'].includes(action)) {
      const cliReport = createReport(action, Boolean(options.dryRun));
      report = cliReport;
      if (options.scope) {
        report.scope = options.scope;
        report.target = path.resolve(options.target!);
      }
      options.nonInteractive = true;
      options.onResource = (resource) => {
        const { source: _source, ...entry } = resource;
        if (
          !cliReport.resources.some(
            (existing) =>
              existing.catalog === entry.catalog && existing.kind === entry.kind && existing.id === entry.id,
          )
        )
          cliReport.resources.push(entry);
      };
      options.onAction = (action) => {
        const resource = action.resource;
        cliReport.actions.push({
          ...action,
          resource: resource ? { catalog: resource.catalog, kind: resource.kind, id: resource.id } : null,
        });
      };
      options.output = {
        log: (message: string) => cliReport.messages.push(message),
        error: (message: string) => cliReport.warnings.push({ code: 'WARNING', message }),
      };
    }
    if (['install', 'update', 'uninstall'].includes(action) && !options.dryRun) {
      release = acquireOperationLock(options.target!);
      readInstallState(fs.realpathSync(options.target!));
    }
    const { executeCommand } = await import('./cli/commands.js');
    const code = await executeCommand(options, report);
    if (release) {
      const unlock = release;
      release = undefined;
      unlock();
    }
    if (report) {
      report.status = code === 0 ? 'ok' : code === 2 ? 'attention' : 'error';
      console.log(JSON.stringify(report, null, 2));
    }
    return code;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const errorCode = (error as NodeJS.ErrnoException).code;
    if (args.includes('--json')) {
      const failure = { code: errorCode || 'INTERNAL_ERROR', message: error.message };
      console.log(
        JSON.stringify({ ...(report || createReport(args[0] || 'help')), status: 'error', errors: [failure] }, null, 2),
      );
    } else console.error(`Error: ${error.message}`);
    return 1;
  } finally {
    if (release) release();
  }
}

if (require.main === module) {
  process.env.KITIA_INSTALLED_VERSION = manifest.version;
  const run =
    process.argv[2] === 'migrate'
      ? import('./migrations/run.js').then(({ main }) => main(process.argv.slice(3)))
      : main();
  run
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch((error: Error) => {
      console.error(`Error: ${error.message}`);
      process.exitCode = 1;
    });
}

export { main };
