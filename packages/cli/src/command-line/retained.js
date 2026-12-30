import { wantsHelp } from '../plugins/help.js';
import { invalidArgument, parseOptions } from './options.js';

function isInteractiveDashboard({ stdin, stdout }) {
  return stdin.isTTY && stdout.isTTY && typeof stdin.setRawMode === 'function';
}

async function runDashboard(args, ctx) {
  const { positionals, options } = parseOptions(args, { 'non-interactive': 'flag' });
  if (positionals.length) throw invalidArgument('Usage: kitia dashboard [--non-interactive]');
  if (options['non-interactive'] || !isInteractiveDashboard(ctx)) {
    return (await import('../inventory/command.js')).runDashboardInventory(ctx);
  }
  if (!ctx.launchDashboard) throw new Error('The package host must provide the interactive dashboard launcher');
  return ctx.launchDashboard({ target: ctx.cwd, nonInteractive: false });
}

function runWeb(args, ctx) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    ctx.stdout.write('Usage: kitia web [--no-open]\n');
    return 0;
  }
  const { positionals, options } = parseOptions(args, { 'no-open': 'flag' });
  if (positionals.length) throw invalidArgument('Usage: kitia web [--no-open]');
  if (!ctx.launchWeb) throw new Error('The package host must provide the local Web launcher');
  return ctx.launchWeb(!options['no-open']);
}

async function runCheck(args, ctx) {
  if (args.some((arg, index) => arg === '--kind' && args[index + 1] === 'plugin')) {
    return (await import('../plugins/command.js')).runPluginArgv('check', args, ctx);
  }
  return (await import('../inventory/command.js')).runCheckCommand(args, ctx);
}

async function runPlugin(args, ctx) {
  if (args[0] === 'contribute' && !wantsHelp(args)) {
    return (await import('../contributions/command.js')).runPluginContributionArgv(args.slice(1), ctx);
  }
  return (await import('../plugins/command.js')).runPluginArgv('plugin', args, ctx);
}

async function runLifecycle(command, args, ctx) {
  if (args[0] === 'plugin') return (await import('../plugins/command.js')).runPluginArgv(command, args, ctx);
  return (await import('../installations/command.js')).runStandaloneLifecycleCommand(command, args, ctx);
}

async function runActivation(command, args, ctx) {
  if (args[0] !== 'plugin' && !wantsHelp(args))
    throw invalidArgument(`kitia ${command} is only supported for native plugins`);
  return (await import('../plugins/command.js')).runPluginArgv(command, args, ctx);
}

const diagnostics = async (command, args, ctx) =>
  (await import('../diagnostics/command.js')).runDiagnosticArgv(command, args, ctx);
const discovery = async (command, args, ctx) =>
  (await import('../catalogs/command.js')).runDiscoveryCommand(command, args, ctx);
const inspection = async (command, args, ctx) =>
  (await import('../source-inspection/command.js')).runCatalogInspectionCommand(command, args, ctx);

const handlers = new Map(
  Object.entries({
    dashboard: (_, args, ctx) => runDashboard(args, ctx),
    web: (_, args, ctx) => runWeb(args, ctx),
    check: (_, args, ctx) => runCheck(args, ctx),
    plugin: (_, args, ctx) => runPlugin(args, ctx),
    install: runLifecycle,
    update: runLifecycle,
    uninstall: runLifecycle,
    enable: runActivation,
    disable: runActivation,
    doctor: diagnostics,
    validate: diagnostics,
    list: discovery,
    search: discovery,
    show: inspection,
    preview: inspection,
    versions: inspection,
    catalog: async (_, args, ctx) => (await import('../catalog-management/command.js')).runCatalogArgv(args, ctx),
    collection: async (_, args, ctx) => (await import('../collections/command.js')).runCollectionArgv(args, ctx),
    contribute: async (_, args, ctx) => (await import('../contributions/command.js')).runContributionArgv(args, ctx),
    migrate: async (_, args, ctx) => (await import('../maintenance/command.js')).runMigrationCommand(args, ctx),
    'self-update': async (_, args, ctx) => (await import('../maintenance/command.js')).runSelfUpdateCommand(args, ctx),
  }),
);

export function runRetainedCommand(command, args, ctx) {
  const handler = handlers.get(command);
  if (!handler) throw invalidArgument(`Unknown command: ${command}`);
  return handler(command, args, ctx);
}
