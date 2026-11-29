import fs from 'node:fs';
import path from 'node:path';

import { loadUserSourceConfiguration } from '../core/catalogs/config.js';
import type { CatalogLoadWarning } from '../core/catalogs/indexes.js';
import { importCollectionText } from '../core/collections/import.js';
import { collectionData } from '../core/collections/manifest.js';
import { signCollectionManifest } from '../core/collections/signatures.js';
import { diagnose } from '../core/diagnostics/doctor.js';
import type { AuditResult } from '../core/inspection/audit.js';
import { executeInstallationOperation, type InstallationMessage } from '../core/installations/lifecycle.js';
import { checkInstalledResources } from '../core/inventory/checks.js';
import { listSourceVersions, uniqueSourceVersionPrefixes } from '../core/resources/history.js';
import { CatalogError, type CatalogResource } from '../core/resources/model.js';
import { catalogEntries, listCatalogResources } from '../core/resources/queries.js';
import { resolveCatalogResource } from '../core/resources/selection.js';
import { formatAuditLines } from '../presentation/inspection-format.js';
import { formatCatalogTable } from '../presentation/resource-tables.js';
import { parseArguments, printHelp, webHelp, type ParsedCliOptions } from './arguments.js';
import { manageCatalogCommand } from './catalog-command.js';
import { selectCatalogResource } from './catalog-picker.js';
import { formatSourceVersionTable } from './history.js';
import { loadCommandCatalogs } from './loading.js';
import type { CliReport } from './report.js';
import { formatSourceResource } from './resource-format.js';
import { runSelfUpdate } from './self-update.js';

type LoadedCatalogs = { sourceResources: CatalogResource[]; unavailable: string[] };
function selectedSourceResource(
  resources: CatalogResource[],
  options: Pick<ParsedCliOptions, 'id' | 'kind' | 'nonInteractive'>,
): Promise<CatalogResource | null> {
  return resolveCatalogResource(
    resources,
    options.id!,
    options.kind,
    options.nonInteractive
      ? (candidates: CatalogResource[]) => {
          throw new CatalogError(
            `Resource '${options.id}' is ambiguous: ${candidates.map((entry) => `${entry.catalog}:${entry.kind}:${entry.id}`).join(', ')}. Specify a kind and source catalog where needed.`,
            'AMBIGUOUS_RESOURCE',
          );
        }
      : selectCatalogResource,
  );
}

async function executeCommand(options: ParsedCliOptions, report?: CliReport): Promise<number> {
  const output = options.output || console;
  if (options.scope === 'user') output.log(`User scope: ${options.target}`);
  if (options.command === 'help') {
    printHelp();
    return 0;
  }
  if (options.command === 'web-help') {
    output.log(webHelp);
    return 0;
  }
  if (options.command === 'self-update') {
    return runSelfUpdate(Boolean(options.yes), Boolean(options.nonInteractive));
  }

  if (options.command === 'collection') {
    if (options.action === 'export') {
      const { sourceResources }: LoadedCatalogs = loadCommandCatalogs({ command: 'list' });
      const unsigned = collectionData(sourceResources, loadUserSourceConfiguration(), options.resourceSelectors!);
      const signed = options.signingKey
        ? signCollectionManifest(unsigned, fs.readFileSync(path.resolve(options.signingKey)))
        : undefined;
      fs.writeFileSync(path.resolve(options.file!), `${JSON.stringify(signed ?? unsigned, null, 2)}\n`, {
        flag: 'w',
      });
      output.log(`Exported resource collection to ${options.file}.`);
      if (signed) output.log(`Signature key fingerprint: ${signed.signature.key_id}`);
      return 0;
    }
    const contents = fs.readFileSync(path.resolve(options.file!), 'utf8');
    const trustedKey = options.trustedKey ? fs.readFileSync(path.resolve(options.trustedKey)) : undefined;
    const names = importCollectionText(contents, undefined, { trustedKey });
    output.log(`Imported resource collection: ${names.length} catalog${names.length === 1 ? '' : 's'} registered.`);
    for (const name of names) output.log(`Added pinned catalog: ${name}`);
    output.log('Resource contents are not included; installation requires retrieving the pinned upstream commit.');
    return 0;
  }
  if (options.command === 'catalog') return manageCatalogCommand(options);
  if (options.command === 'versions') {
    const { sourceResources }: LoadedCatalogs = loadCommandCatalogs({ ...options, command: 'list' });
    const candidates = sourceResources.filter(
      (entry) =>
        entry.kind === options.kind &&
        entry.id === options.id &&
        entry.source_repository &&
        entry.source_path &&
        (!options.catalog || entry.catalog === options.catalog),
    );
    if (!candidates.length) {
      throw new CatalogError(`GitHub source ${options.kind} not found: ${options.id}`, 'RESOURCE_NOT_FOUND');
    }
    if (candidates.length > 1) {
      throw new CatalogError(
        `${options.kind} '${options.id}' is ambiguous: ${candidates.map((entry) => entry.catalog).join(', ')}. Specify --catalog.`,
        'AMBIGUOUS_RESOURCE',
      );
    }
    const [resource] = candidates;
    const versions = listSourceVersions(resource);
    output.log(
      `Commit history for ${resource.catalog}:${resource.kind}:${resource.id} (up to 500 newest commits; date is commit committer date):`,
    );
    for (const row of formatSourceVersionTable(versions, process.stdout.isTTY ? process.stdout.columns : undefined))
      output.log(row);
    if (!versions.length) output.log('No commits found for this resource path.');
    return 0;
  }
  if (options.command === 'doctor') {
    const result = diagnose(options);
    if (report) {
      report.checks = result.checks;
    } else {
      for (const check of result.checks) console.log(`${check.status.toUpperCase()} ${check.id}: ${check.message}`);
    }
    return result.attention ? (report ? 2 : 1) : 0;
  }

  const { sourceResources, unavailable }: LoadedCatalogs = loadCommandCatalogs(
    options,
    (warning: CatalogLoadWarning) => {
      if (report) report.warnings.push(warning);
      else if (options.json) console.error(JSON.stringify(warning));
      else output.error(`Warning: ${warning.message}`);
    },
  );
  const allResources = catalogEntries(sourceResources);

  if (options.command === 'validate') {
    console.log(`Validated ${sourceResources.length} resources across configured user catalogs.`);
    return unavailable.length ? 1 : 0;
  }
  if (options.command === 'list' || options.command === 'search') {
    const matches: CatalogResource[] = listCatalogResources(sourceResources, options);
    if (options.json) {
      console.log(
        JSON.stringify(
          matches.map(({ source, applyTo, ...entry }: CatalogResource & { source?: unknown }) => entry),
          null,
          2,
        ),
      );
    } else {
      console.log(formatCatalogTable(matches, process.stdout));
      if (!matches.length) console.log('No matching resources.');
    }
    return unavailable.length ? 1 : 0;
  }
  if (options.command === 'check') {
    const result = checkInstalledResources(options.target!, sourceResources, options);
    if (report) {
      report.resources = result.resources;
      report.messages = result.messages;
      return result.updateAvailable || unavailable.length ? 2 : 0;
    }
    for (const message of result.messages) console.log(message);
    if (result.updateAvailable) console.log('Updates or installation issues require attention.');
    return result.updateAvailable || unavailable.length ? 1 : 0;
  }
  if (options.command === 'show') {
    const resource = await selectedSourceResource(allResources, options);
    if (resource) output.log(formatSourceResource(resource));
    return 0;
  }
  const operation = options.command;
  if (operation === 'install' || operation === 'preview' || operation === 'update' || operation === 'uninstall') {
    const result = await executeInstallationOperation(
      {
        ...options,
        target: options.target!, // Only mutations use the target, and their parser always sets it.
        planOnly: options.json,
        operation,
        onMessage: ({ level, text }: InstallationMessage) => output[level](text),
        onAudit: (audit: AuditResult) => {
          for (const line of formatAuditLines(audit)) output.log(line);
        },
      },
      sourceResources,
      selectedSourceResource,
    );
    if (result.preview !== undefined) output.log(`${formatSourceResource(result.resource!)}\n\n${result.preview}`);
    return result.status;
  }
  throw new CatalogError(`Unsupported command: ${options.command}`);
}

export { parseArguments, printHelp, catalogEntries, listCatalogResources, executeCommand };
