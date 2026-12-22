import { parseOptions } from '../command-line/options.js';
import { terminalLine } from '../source-inspection/installed.js';

const MIGRATION_HELP = `Usage: kitia migrate [--dry-run | --apply]

Inspect Project and Home inventories. Version 1 is current and has no historical migration path.
`;
const SELF_UPDATE_HELP = `Usage: kitia self-update [--yes]

Update only a verified global npm or pnpm installation. Confirmation is required unless --yes is passed.
`;
const MANUAL_UPDATE =
  'Update with your original installer. For one-off runs, use npx --yes @grasdouble/kitia@latest or pnpm dlx @grasdouble/kitia@latest.';
const SELF_UPDATE_UNAVAILABLE = `No matching global npm or pnpm installation was found. ${MANUAL_UPDATE}`;
async function getMigrationAdapter() {
  const { createInventoryMigrationAdapter } = await import('@grasdouble/kitia-node-adapters/maintenance');
  return createInventoryMigrationAdapter();
}

async function getSelfUpdateAdapter(ctx) {
  const { createSelfUpdateAdapter } = await import('@grasdouble/kitia-node-adapters/maintenance');
  return createSelfUpdateAdapter({
    ...(ctx.home ? { home: ctx.home } : {}),
    ...(ctx.env ? { env: ctx.env } : {}),
  });
}

function write(stdout, text) {
  stdout.write(text);
  return 0;
}

function fail(stderr, error) {
  stderr.write(`kitia: ${terminalLine(error.message)}\n`);
  return 1;
}

function isHelp(args) {
  return args.length === 1 && (args[0] === '--help' || args[0] === '-h');
}

function migrationSummary(target) {
  return target.state === 'missing'
    ? `${target.label}: no inventory; skipped.\n`
    : `${target.label}: inventory already at version ${target.version}; skipped.\n`;
}

export async function runMigrationCommand(args, ctx) {
  if (isHelp(args)) return write(ctx.stdout, MIGRATION_HELP);
  try {
    const { positionals, options } = parseOptions(args, {
      apply: 'flag',
      'dry-run': 'flag',
    });
    if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`);
    if (options.apply && options['dry-run']) throw new Error('--apply and --dry-run cannot be combined.');
    const migrationAdapter = await getMigrationAdapter();
    const targets = await migrationAdapter.inspectTargets(ctx.cwd, ctx.home);
    for (const target of targets) ctx.stdout.write(migrationSummary(target));
    ctx.stdout.write('No inventory changes are required.\n');
    return 0;
  } catch (error) {
    return fail(ctx.stderr, error);
  }
}

function confirmUpdate(options, ctx, update) {
  if (options.yes) return true;
  if (options['non-interactive'] || !ctx.stdin.isTTY || !ctx.stdout.isTTY) {
    throw new Error('Confirmation is required; rerun with --yes to update non-interactively.');
  }
  return ctx.confirm(`Update Kitia globally with ${update.manager}?`);
}

export async function runSelfUpdateCommand(args, ctx) {
  if (isHelp(args)) return write(ctx.stdout, SELF_UPDATE_HELP);
  try {
    const { positionals, options } = parseOptions(args, { yes: 'flag', 'non-interactive': 'flag' });
    if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`);
    const selfUpdateAdapter = await getSelfUpdateAdapter(ctx);

    const update = await selfUpdateAdapter.prepare(ctx.entryPath);
    if (!update) throw new Error(SELF_UPDATE_UNAVAILABLE);
    if (!(await confirmUpdate(options, ctx, update))) return write(ctx.stdout, 'Update cancelled.\n');
    await update.apply();
    return write(ctx.stdout, 'Kitia is up to date. Restart Kitia to use the installed version.\n');
  } catch (error) {
    return fail(ctx.stderr, error);
  }
}
