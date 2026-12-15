import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';

import {
  contributionDestinations,
  contributionOptions,
  reviewContribution,
  submitContribution,
  type ContributionReview,
  type ContributionSelector,
} from '../application/contribution.js';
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

function safeTerminalText(value: string): string {
  return value.replace(
    /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g,
    (character) => `\\x${character.charCodeAt(0).toString(16).padStart(2, '0')}`,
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
          `${label} '${safeTerminalText(selected)}' is not available. Choose from: ${values.map(safeTerminalText).join(', ')}`,
        );
      return selected;
    }
    if (!prompt) {
      throw new CatalogError(`${label} is required; choose one of: ${values.map(safeTerminalText).join(', ')}`);
    }
    output.log(
      `${label} choices: ${values.map((value, index) => `${index + 1}) ${safeTerminalText(value)}`).join('  ')}`,
    );
    const answer = await prompt.question(`${label}: `);
    const numeric = Number(answer);
    const value = Number.isInteger(numeric) && numeric > 0 ? values[numeric - 1] : answer;
    if (!value || !values.includes(value)) throw new CatalogError(`Invalid ${label.toLowerCase()} selection.`);
    return value;
  };
  try {
    if (available.copyWarning) output.log(safeTerminalText(available.copyWarning));
    const catalog = await choose(
      'Catalog',
      available.catalogs.map(({ name }) => name),
      available.sourcePath ? available.catalogs[0].name : options.catalog,
    );
    const automaticCopy =
      available.sourcePath && !available.copyWarning && available.copies.length === 1 ? available.copies[0] : undefined;
    if (available.sourcePath && !options.copy && !automaticCopy && !interactive) {
      throw new CatalogError(
        `Choose one changed copy with --copy <path>: ${available.copies.map(safeTerminalText).join(', ')}`,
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
      output.log(`Local resource: ${scope}:${options.kind}:${safeTerminalText(options.id!)}`);
      output.log(`Published resource: ${value.repository}:${safeTerminalText(value.id)}`);
      output.log(`Base: ${value.baseBranch} @ ${value.baseCommit}`);
      output.log(
        `Push repository: ${value.pushRepository} (${value.visibility}; ${value.createFork ? 'create a fork' : value.repository === value.pushRepository ? 'use catalog repository' : 'use existing fork'})`,
      );
      output.log('Files:');
      for (const file of value.files) {
        output.log(
          `  ${file.change ? `${file.change.toUpperCase()} ` : ''}${safeTerminalText(file.source)} -> ${safeTerminalText(file.path)}${file.change === 'delete' ? '' : ` (${file.size} bytes, sha256 ${file.sha256}${file.executable ? ', executable' : ''})`}`,
        );
        const preview = file.patch ?? file.text;
        if (preview !== null)
          output.log(
            preview
              .split('\n')
              .map((line) => `    ${safeTerminalText(line)}`)
              .join('\n'),
          );
        else output.log('    [binary or blocked content; see size and hash]');
      }
      if (value.excluded.length) output.log(`Excluded: ${value.excluded.map(safeTerminalText).join(', ')}`);
      if (value.blocked.length)
        output.log(
          `Blocked (detected secrets; must be resolved before submission): ${value.blocked.map(safeTerminalText).join(', ')}`,
        );
      if (value.problem) output.log(`Blocked (catalog validation): ${safeTerminalText(value.problem)}`);
    };
    printReview(review);
    output.log(`Suggested PR title: ${safeTerminalText(options.title ?? review.title)}`);
    output.log(`Suggested PR body:\n${safeTerminalText(options.body ?? review.body)}`);
    if (options.previewOnly || !prompt) return 0;
    const optional = review.files.filter((file) => available.sourcePath || file.source !== copy);
    if (optional.length) {
      output.log(
        `Optional files: ${optional.map(({ source }, index) => `${index + 1}) ${safeTerminalText(source)}`).join('  ')}`,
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
      options.title ?? ((await prompt.question(`PR title [${safeTerminalText(review.title)}]: `)) || review.title);
    let body = options.body ?? ((await prompt.question('PR body (Enter keeps suggested text): ')) || review.body);
    while (true) {
      output.log(`Proposed title: ${safeTerminalText(title)}`);
      output.log(`Proposed body:\n${safeTerminalText(body)}`);
      if ((await prompt.question('Submit this pull request? [y/N] ')).trim().toLowerCase() !== 'y') {
        output.log('Contribution not submitted.');
        return 0;
      }
      try {
        const url = await submitContribution(targets, { request, stamp: review.stamp, title, body });
        output.log(`Contribution submitted: ${safeTerminalText(url)}`);
        return 0;
      } catch (error) {
        if (!(error instanceof CatalogError) || error.code !== 'STALE_SOURCE') throw error;
        output.log('The reviewed content or catalog base changed. Refreshing the review before submission.');
        review = await reviewContribution(targets, request);
        printReview(review);
        if (review.blocked.length) throw new CatalogError('The refreshed review is blocked by detected secrets.');
        if (review.problem) throw new CatalogError(review.problem);
        title =
          options.title ?? ((await prompt.question(`PR title [${safeTerminalText(review.title)}]: `)) || review.title);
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
