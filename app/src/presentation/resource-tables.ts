import type { ScanError } from '../core/inventory/checks.js';
import { dashboardStatus } from '../core/inventory/view.js';
import { CatalogError, type CatalogResource } from '../core/resources/model.js';
import { adaptiveColumnWidths, type ColumnWidthRule } from './table-layout.js';
import { TERMINAL_ANSI_CODES, TERMINAL_RESOURCE_COLORS } from './terminal-colors.js';

type TerminalColor = keyof typeof TERMINAL_ANSI_CODES;
type InstalledColumnWidths = {
  scope: number;
  catalog: number;
  kind: number;
  id: number;
  status: number;
  description: number;
  compact: boolean;
};

function fitColumn(value: unknown, width: number): string {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  const characters = Array.from(text);
  const fitted = characters.length <= width ? text : `${characters.slice(0, Math.max(0, width - 3)).join('')}...`;
  return fitted.padEnd(width);
}

type TerminalOutput = NodeJS.WriteStream;

type CatalogTableRow = Pick<CatalogResource, 'catalog' | 'id' | 'status' | 'description' | 'source_repository'> & {
  kind: CatalogResource['kind'] | 'plugin';
};

function catalogColumnWidths(resources: CatalogTableRow[], width: number | undefined, markerWidth = 0): number[] {
  const contentWidth = (header: string, value: (resource: CatalogTableRow) => unknown) =>
    resources.reduce((maximum, resource) => Math.max(maximum, String(value(resource) || '').length), header.length);
  const kindWidth = contentWidth('KIND', (resource) => resource.kind);
  const catalogWidth = contentWidth('CATALOG', (resource) => resource.catalog);
  const idWidth = contentWidth('ID', (resource) => resource.id);
  const statusWidth = contentWidth('STATUS', (resource) => resource.status || '-');
  const compact = typeof width === 'number' && Number.isFinite(width) && width < 58;
  const rules: ColumnWidthRule[] = [
    {
      contentWidth: catalogWidth,
      minWidth: compact ? 7 : catalogWidth,
      growWeight: 1,
      shrinkWeight: 1,
    },
    { contentWidth: kindWidth, minWidth: kindWidth, shrinkWeight: 0 },
    { contentWidth: idWidth, minWidth: compact ? 6 : idWidth, growWeight: 1, shrinkWeight: 1 },
    { contentWidth: statusWidth, minWidth: statusWidth, shrinkWeight: 0 },
    {
      contentWidth: contentWidth('DESCRIPTION', (resource) => resource.description),
      minWidth: 12,
      growWeight: 2,
      shrinkWeight: 4,
    },
  ];
  const naturalWidth = rules.reduce((sum, rule) => sum + rule.contentWidth, rules.length - 1);
  const availableWidth =
    typeof width === 'number' && Number.isFinite(width) ? Math.max(1, width - markerWidth) : naturalWidth;
  return adaptiveColumnWidths(availableWidth, rules);
}

function formatCatalogHeader(columns: number[], markerWidth = 0, color = supportsColor()): string {
  const labels = ['CATALOG', 'KIND', 'ID', 'STATUS', 'DESCRIPTION'];
  return (
    ' '.repeat(markerWidth) +
    labels.map((label, index) => colorize(fitColumn(label, columns[index]), 'bold', color)).join(' ')
  );
}

function formatCatalogRow(resource: CatalogTableRow, columns: number[], marker = '', color = supportsColor()): string {
  const statusColor =
    resource.status === 'experimental'
      ? TERMINAL_RESOURCE_COLORS.catalogStatus.experimental
      : resource.status === 'stable'
        ? TERMINAL_RESOURCE_COLORS.catalogStatus.stable
        : resource.status === 'deprecated'
          ? TERMINAL_RESOURCE_COLORS.catalogStatus.deprecated
          : TERMINAL_RESOURCE_COLORS.catalogStatus.unknown;
  const catalogColor = resource.source_repository
    ? TERMINAL_RESOURCE_COLORS.catalogRepository.connected
    : TERMINAL_RESOURCE_COLORS.catalogRepository.missing;
  const values = [
    colorize(fitColumn(resource.catalog, columns[0]), catalogColor, color),
    colorize(fitColumn(resource.kind, columns[1]), TERMINAL_RESOURCE_COLORS.terminalKind, color),
    fitColumn(resource.id, columns[2]),
    colorize(fitColumn(resource.status || '-', columns[3]), statusColor, color),
    fitColumn(resource.description, columns[4]),
  ];
  const prefix = marker ? colorize(marker, TERMINAL_RESOURCE_COLORS.selected, color) : '';
  return `${prefix}${values.join(' ')}`;
}

function formatCatalogTable(resources: CatalogTableRow[], output: TerminalOutput = process.stdout): string {
  const color = supportsColor(output);
  const width = output.isTTY ? output.columns || 100 : undefined;
  const columns = catalogColumnWidths(resources, width);
  return [
    formatCatalogHeader(columns, 0, color),
    ...resources.map((resource) => formatCatalogRow(resource, columns, '', color)),
  ].join('\n');
}

function installedColumnWidths(resources: CatalogResource[], width: number | undefined): InstalledColumnWidths {
  const compact = typeof width === 'number' && Number.isFinite(width) && width < 48;
  const contentWidth = (header: string, value: (resource: CatalogResource) => unknown) =>
    resources.reduce((maximum, resource) => Math.max(maximum, String(value(resource) || '').length), header.length);
  const kindWidth = contentWidth('KIND', (resource) => resource.kind);
  const scopeWidth = contentWidth('SCOPE', (resource) => resource.scope || 'project');
  const catalogWidth = contentWidth('CATALOG', (resource) => resource.catalog);
  const idWidth = contentWidth('ID', (resource) => resource.id);
  const statusWidth = contentWidth('STATUS', (resource) => dashboardStatus(resource));
  const rules: ColumnWidthRule[] = [
    { contentWidth: scopeWidth, minWidth: scopeWidth, shrinkWeight: 0 },
    {
      contentWidth: catalogWidth,
      minWidth: compact ? 6 : catalogWidth,
      maxWidth: catalogWidth + 4,
      growWeight: 1,
      shrinkWeight: 1,
    },
    { contentWidth: kindWidth, minWidth: kindWidth, shrinkWeight: 0 },
    { contentWidth: idWidth, minWidth: compact ? 6 : idWidth, growWeight: 1, shrinkWeight: 1 },
    { contentWidth: statusWidth, minWidth: statusWidth, shrinkWeight: 0 },
    ...(!compact
      ? [
          {
            contentWidth: contentWidth('DESCRIPTION', (resource) => resource.description),
            minWidth: 12,
            growWeight: 3,
            shrinkWeight: 4,
          },
        ]
      : []),
  ];
  const naturalWidth = rules.reduce((sum, rule) => sum + rule.contentWidth, rules.length - 1);
  const widths = adaptiveColumnWidths(
    typeof width === 'number' && Number.isFinite(width) ? width : naturalWidth,
    rules,
  );
  return {
    scope: widths[0],
    catalog: widths[1],
    kind: widths[2],
    id: widths[3],
    status: widths[4],
    description: compact ? 0 : widths[5],
    compact,
  };
}

function formatInstalledHeader(columns: InstalledColumnWidths): string {
  const headers: Array<[string, number]> = [
    ['SCOPE', columns.scope],
    ['CATALOG', columns.catalog],
    ['KIND', columns.kind],
    ['ID', columns.id],
    ['STATUS', columns.status],
  ];
  if (!columns.compact) headers.push(['DESCRIPTION', columns.description]);
  return headers
    .filter(([, columnWidth]) => columnWidth > 0)
    .map(([label, columnWidth]) => fitColumn(label, columnWidth))
    .join(' ');
}

function formatInstalledRow(
  resource: CatalogResource,
  columns: InstalledColumnWidths,
  marker = '',
  color = supportsColor(),
): string {
  const status = dashboardStatus(resource);
  const statusColor =
    status === 'unmanaged'
      ? TERMINAL_RESOURCE_COLORS.inventoryStatus.unmanaged
      : status === 'attention'
        ? TERMINAL_RESOURCE_COLORS.inventoryStatus.attention
        : status === 'update'
          ? TERMINAL_RESOURCE_COLORS.selected
          : TERMINAL_RESOURCE_COLORS.inventoryStatus.current;
  const scopeColor =
    resource.scope === 'user'
      ? TERMINAL_RESOURCE_COLORS.terminalScope.user
      : TERMINAL_RESOURCE_COLORS.terminalScope.project;
  const catalogColor = resource.source_repository
    ? TERMINAL_RESOURCE_COLORS.catalogRepository.connected
    : TERMINAL_RESOURCE_COLORS.catalogRepository.missing;
  const fields: Array<[string, number]> = [
    [colorize(fitColumn(`${marker}${resource.scope || 'project'}`, columns.scope), scopeColor, color), columns.scope],
    [colorize(fitColumn(resource.catalog, columns.catalog), catalogColor, color), columns.catalog],
    [colorize(fitColumn(resource.kind, columns.kind), TERMINAL_RESOURCE_COLORS.terminalKind, color), columns.kind],
    [fitColumn(resource.id, columns.id), columns.id],
    [colorize(fitColumn(status, columns.status), statusColor, color), columns.status],
    [fitColumn(resource.description, columns.description), columns.description],
  ];
  return fields
    .filter(([, width]) => width > 0)
    .map(([value]) => value)
    .join(' ');
}

function renderInstalledResources(
  resources: CatalogResource[],
  output: TerminalOutput = process.stdout,
  errors: ScanError[] = [],
): string {
  const width = output.isTTY ? output.columns || 100 : undefined;
  const columns = installedColumnWidths(resources, width);
  const lines = resources.length
    ? [
        formatInstalledHeader(columns),
        ...resources.flatMap((resource) => [
          formatInstalledRow(resource, columns, '', supportsColor(output)),
          ...(columns.compact && resource.description && width !== undefined
            ? [`  ${truncateDescription(resource.description, Math.max(4, width - 2))}`]
            : []),
        ]),
      ]
    : ['No catalog-managed resources found in project or user scope.'];
  if (errors.length) {
    lines.push('', ...errors.map((error) => `Error (${error.scope} scope, ${error.code}): ${error.message}`));
  }
  return lines.join('\n');
}

function truncateDescription(description: string, maxLength = 80): string {
  const characters = Array.from(description);
  if (characters.length <= maxLength) {
    return description;
  }
  return `${characters
    .slice(0, Math.max(0, maxLength - 3))
    .join('')
    .trimEnd()}...`;
}

function supportsColor(stream: { isTTY?: boolean } = process.stdout, env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(stream.isTTY && !env.NO_COLOR && env.TERM !== 'dumb');
}

function colorize(value: string, color: TerminalColor, enabled = supportsColor()): string {
  if (!enabled) {
    return value;
  }
  const code = TERMINAL_ANSI_CODES[color];
  if (typeof code !== 'string' || !code) {
    throw new CatalogError(`Unknown terminal color: ${color}`);
  }
  return `\u001b[${code}m${value}\u001b[0m`;
}

export {
  catalogColumnWidths,
  formatCatalogHeader,
  formatCatalogRow,
  formatCatalogTable,
  renderInstalledResources,
  supportsColor,
};
