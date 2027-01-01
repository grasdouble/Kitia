import { resolve } from 'node:path';

import { createCollectionAdapter } from '@grasdouble/kitia-node-adapters/collections';

import { invalidArgument, parseOptions } from '../command-line/options.js';
import { exportResourceCollection, importResourceCollection } from './index.js';

const usage = `Usage: kitia collection export <file> <catalog:kind:id...> [--signing-key <private-pem>]
       kitia collection import <file> [--trusted-key <public-pem>]
`;

function selectorForDefinitions(selector, definitions) {
  const [catalog, kind, id] = selector.split(':');
  if (!catalog || !kind || !id || selector.split(':').length !== 3)
    throw invalidArgument(`Invalid resource selector: ${selector}`);
  const definition = definitions.find(({ name }) => name.toUpperCase() === catalog.toUpperCase());
  if (!definition) throw new Error(`Unknown catalog: ${catalog}`);
  return `${definition.id}:${kind}:${id}`;
}

async function exportCommand(args, ctx, ports) {
  const {
    options,
    positionals: [file, ...selectors],
  } = parseOptions(args, { 'signing-key': 'value' });
  if (!file || !selectors.length) throw invalidArgument(usage.trimEnd());
  const definitions = await ctx.catalogDefinitions.list();
  const signingKey = options['signing-key'];
  await exportResourceCollection(
    resolve(ctx.cwd, file),
    {
      selectors: selectors.map((selector) => selectorForDefinitions(selector, definitions)),
      signingKeyPath: signingKey && resolve(ctx.cwd, signingKey),
    },
    ports,
  );
  ctx.stdout.write(`Exported ${selectors.length} pinned resource references to ${file}.\n`);
  return 0;
}

async function importCommand(args, ctx, ports) {
  const { options, positionals } = parseOptions(args, { 'trusted-key': 'value' });
  if (positionals.length !== 1) throw invalidArgument(usage.trimEnd());
  const trustedKey = options['trusted-key'];
  const result = await importResourceCollection(
    resolve(ctx.cwd, positionals[0]),
    {
      trustedKeyPath: trustedKey && resolve(ctx.cwd, trustedKey),
    },
    ports,
  );
  ctx.stdout.write(`Imported ${result.resources} resource references from ${result.imported.length} catalogs.\n`);
  return 0;
}

export function runCollectionArgv([command, ...args], ctx) {
  if (command === '--help' || command === '-h') {
    ctx.stdout.write(usage);
    return 0;
  }
  const ports = { ...createCollectionAdapter(ctx), catalogDefinitions: ctx.catalogDefinitions };
  if (command === 'export') return exportCommand(args, ctx, ports);
  if (command === 'import') return importCommand(args, ctx, ports);
  throw invalidArgument(usage.trimEnd());
}
