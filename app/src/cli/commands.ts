import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';

import { readCatalogPlugins } from '../application/catalog-plugins.js';
import {
  contributionDestinations,
  contributionOptions,
  reviewContribution,
  submitContribution,
  type ContributionReview,
  type ContributionSelector,
} from '../application/contribution.js';
import { createPluginManager } from '../application/plugins.js';
import type { InstallationTargets } from '../application/snapshot.js';
import { loadUserSourceConfiguration } from '../core/catalogs/config.js';
import type { CatalogLoadWarning } from '../core/catalogs/indexes.js';
import { importCollectionText } from '../core/collections/import.js';
import { collectionData } from '../core/collections/manifest.js';
import { signCollectionManifest } from '../core/collections/signatures.js';
import { diagnose } from '../core/diagnostics/doctor.js';
import type { AuditResult } from '../core/inspection/audit.js';
import { executeInstallationOperation, type InstallationMessage } from '../core/installations/lifecycle.js';
import { checkInstalledResources } from '../core/inventory/checks.js';
import { pluginClients } from '../core/plugins/model.js';
import { listSourceVersions, uniqueSourceVersionPrefixes } from '../core/resources/history.js';
import { CatalogError, type CatalogResource } from '../core/resources/model.js';
import { catalogEntries, listCatalogResources } from '../core/resources/queries.js';
import { matchesSearch } from '../core/resources/search.js';
import { resolveCatalogResource } from '../core/resources/selection.js';
import { contributionReviewLines, safeContributionTerminalText } from '../presentation/contribution-format.js';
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

async function runContribution(options: ParsedCliOptions, output: Pick<Console, 'log'>): Promise<number> {
  const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  if (!interactive && !options.previewOnly) {
    throw new CatalogError(
      'Submitting a contribution requires an interactive TTY; use --preview-only to review without submitting.',
    );
  }
  const targets: InstallationTargets = {
    project: fs.realpathSync(path.resolve(options.target || '.')),
    user: fs.realpathSync(os.homedir()),
  };
  const scope = options.scope || 'project';
  if (options.installedContribution && options.destination)
    throw new CatalogError(
      '--installed uses the recorded source path and cannot be combined with --destination.',
      'INVALID_ARGUMENT',
    );
  const selector: ContributionSelector = {
    scope,
    kind: options.kind!,
    id: options.id!,
    ...(options.installedContribution ? { installed: true, catalog: options.catalog } : {}),
  };
  const available = await contributionOptions(targets, selector, options.copy);
  if (selector.installed && !available.copies.length)
    throw new CatalogError(available.copyWarning ?? 'No eligible local changes in any installed copy.', 'NO_CHANGES');
  const prompt = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : undefined;
  const choose = async (label: string, values: string[], selected?: string): Promise<string> => {
    if (!values.length) throw new CatalogError(`No ${label.toLowerCase()} choices are available.`);
    if (selected) {
      if (!values.includes(selected))
        throw new CatalogError(
          `${label} '${safeContributionTerminalText(selected)}' is not available. Choose from: ${values.map(safeContributionTerminalText).join(', ')}`,
        );
      return selected;
    }
    if (!prompt) {
      throw new CatalogError(
        `${label} is required; choose one of: ${values.map(safeContributionTerminalText).join(', ')}`,
      );
    }
    output.log(
      `${label} choices: ${values.map((value, index) => `${index + 1}) ${safeContributionTerminalText(value)}`).join('  ')}`,
    );
    const answer = await prompt.question(`${label}: `);
    const numeric = Number(answer);
    const value = Number.isInteger(numeric) && numeric > 0 ? values[numeric - 1] : answer;
    if (!value || !values.includes(value)) throw new CatalogError(`Invalid ${label.toLowerCase()} selection.`);
    return value;
  };
  try {
    if (available.copyWarning) output.log(safeContributionTerminalText(available.copyWarning));
    const catalog = await choose(
      'Catalog',
      available.catalogs.map(({ name }) => name),
      available.sourcePath ? available.catalogs[0].name : options.catalog,
    );
    const automaticCopy =
      available.sourcePath && !available.copyWarning && available.copies.length === 1 ? available.copies[0] : undefined;
    if (available.sourcePath && !options.copy && !automaticCopy && !interactive) {
      throw new CatalogError(
        `Choose one changed copy with --copy <path>: ${available.copies.map(safeContributionTerminalText).join(', ')}`,
        'INVALID_ARGUMENT',
      );
    }
    const copy = await choose('Copy', available.copies, options.copy ?? automaticCopy);
    const destination =
      available.sourcePath ??
      (await choose('Destination', await contributionDestinations(catalog, options.kind!), options.destination));
    const request = {
      selector,
      catalog,
      copy,
      destination,
      exclude: [...new Set(options.exclude || [])],
    };
    let review = await reviewContribution(targets, request);
    const printReview = (value: ContributionReview) => {
      output.log(`Local resource: ${scope}:${options.kind}:${safeContributionTerminalText(options.id!)}`);
      for (const line of contributionReviewLines(value)) output.log(line);
    };
    printReview(review);
    output.log(`Suggested PR title: ${safeContributionTerminalText(options.title ?? review.title)}`);
    output.log(`Suggested PR body:\n${safeContributionTerminalText(options.body ?? review.body)}`);
    if (options.previewOnly || !prompt) return 0;
    const optional = review.files.filter((file) => available.sourcePath || file.source !== copy);
    if (optional.length) {
      output.log(
        `Optional files: ${optional.map(({ source }, index) => `${index + 1}) ${safeContributionTerminalText(source)}`).join('  ')}`,
      );
      const extra = await prompt.question('Optional file numbers to exclude (comma separated; Enter to keep all): ');
      if (extra.trim()) {
        const indices = extra.split(',').map((value) => Number(value.trim()) - 1);
        if (indices.some((index) => !Number.isInteger(index) || !optional[index])) {
          throw new CatalogError('Select optional files by their displayed numbers.');
        }
        request.exclude.push(...indices.map((index) => optional[index].source));
        request.exclude = [...new Set(request.exclude)];
        review = await reviewContribution(targets, request);
        printReview(review);
      }
    }
    if (review.blocked.length)
      throw new CatalogError(
        'Contribution is blocked by detected secrets; exclude those optional files or remove the secret and review again.',
      );
    if (review.problem) throw new CatalogError(review.problem);
    let title =
      options.title ??
      ((await prompt.question(`PR title [${safeContributionTerminalText(review.title)}]: `)) || review.title);
    let body = options.body ?? ((await prompt.question('PR body (Enter keeps suggested text): ')) || review.body);
    while (true) {
      output.log(`Proposed title: ${safeContributionTerminalText(title)}`);
      output.log(`Proposed body:\n${safeContributionTerminalText(body)}`);
      if ((await prompt.question('Submit this pull request? [y/N] ')).trim().toLowerCase() !== 'y') {
        output.log('Contribution not submitted.');
        return 0;
      }
      try {
        const url = await submitContribution(targets, { request, stamp: review.stamp, title, body });
        output.log(`Contribution submitted: ${safeContributionTerminalText(url)}`);
        return 0;
      } catch (error) {
        if (!(error instanceof CatalogError) || error.code !== 'STALE_SOURCE') throw error;
        output.log('The reviewed content or catalog base changed. Refreshing the review before submission.');
        review = await reviewContribution(targets, request);
        printReview(review);
        if (review.blocked.length) throw new CatalogError('The refreshed review is blocked by detected secrets.');
        if (review.problem) throw new CatalogError(review.problem);
        title =
          options.title ??
          ((await prompt.question(`PR title [${safeContributionTerminalText(review.title)}]: `)) || review.title);
        body =
          options.body ?? ((await prompt.question('PR body (Enter keeps refreshed suggested text): ')) || review.body);
      }
    }
  } finally {
    prompt?.close();
  }
}

async function executeCommand(options: ParsedCliOptions, report?: CliReport): Promise<number> {
  const output = options.output || console;
  if (options.command === 'contribute') return runContribution(options, output);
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

  if (options.command === 'check' && options.pluginKind) {
    const inventory = await createPluginManager(path.resolve(options.target ?? '.')).inventory(options.pluginClient);
    if (options.scope) inventory.plugins = inventory.plugins.filter((plugin) => plugin.scope === options.scope);
    if (options.json) console.log(JSON.stringify(inventory, null, 2));
    else {
      for (const plugin of inventory.plugins) {
        output.log(
          `${pluginClients[plugin.client]} · ${safeContributionTerminalText(plugin.id)} · ${safeContributionTerminalText(plugin.scope ?? 'No selectable scope')} · ${plugin.enabled === undefined ? 'Enabled state unknown' : plugin.enabled ? 'Enabled' : 'Disabled'}${plugin.version ? ` · ${safeContributionTerminalText(plugin.version)}` : ''}${plugin.status ? ` · ${safeContributionTerminalText(plugin.status)}` : ''}`,
        );
      }
      for (const client of inventory.clients)
        for (const issue of client.issues) output.log(`${client.client}: ${issue}`);
      if (!inventory.plugins.length && !inventory.clients.some((client) => client.issues.length))
        output.log('No installed marketplace plugins found.');
    }
    return inventory.clients.some((client) => client.issues.length) ? 2 : 0;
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
    const resourceMatches = options.pluginKind ? [] : listCatalogResources(sourceResources, options);
    const pluginMatches =
      options.kind || options.tag || options.status || options.license
        ? []
        : readCatalogPlugins(options.catalog ? [options.catalog] : undefined).filter((plugin) =>
            matchesSearch(
              {
                ...plugin,
                source_repository: plugin.repository,
                owner: `${plugin.client} ${pluginClients[plugin.client]}`,
              },
              options.query,
            ),
          );
    if (options.json) {
      const resources = resourceMatches.map(
        ({ source, applyTo, ...entry }: CatalogResource & { source?: unknown }) => entry,
      );
      console.log(JSON.stringify([...resources, ...pluginMatches], null, 2));
    } else {
      const pluginRows = pluginMatches.map((plugin) => ({
        kind: plugin.kind,
        id: plugin.id,
        catalog: safeContributionTerminalText(plugin.catalog),
        source_repository: plugin.repository,
        description: [pluginClients[plugin.client], plugin.version, plugin.description].filter(Boolean).join(' · '),
      }));
      console.log(formatCatalogTable([...resourceMatches, ...pluginRows], process.stdout));
      if (!resourceMatches.length && !pluginMatches.length) console.log('No matching resources.');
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
