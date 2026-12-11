import { DASHBOARD_THEME } from '../../colors.js';
import { fitText } from '../../helpers.mjs';
import type { DashboardMouseTarget } from '../../input-transport.mjs';
import { modalFrame, choiceGroup, selectableOption } from '../../modals.mjs';

const { semantic } = DASHBOARD_THEME;
type CatalogButtonTarget = Extract<DashboardMouseTarget, { type: 'catalog-modal-button' }>;
type CatalogChoice = { label: string; color?: string; mouseTarget: DashboardMouseTarget };

function optionTarget(index: number): DashboardMouseTarget {
  return { type: 'catalog-modal-option', index };
}

function button(label: string, action: CatalogButtonTarget['action'], color?: string): CatalogChoice {
  return { label, color, mouseTarget: { type: 'catalog-modal-button', action } };
}

function choiceRows(columns: number, choices: CatalogChoice[], selected = 0, alignRight = false) {
  const width = Math.max(20, Math.min(80, columns - 4)) - 4;
  const group = choiceGroup('', choices, selected);
  const rows =
    group.text.length <= width
      ? [group]
      : choices.map((choice, index) => choiceGroup('', [choice], index === selected ? 0 : -1));
  return rows.map((row) => ({ ...row, alignRight }));
}

function footer(columns: number, ...buttons: CatalogChoice[]) {
  return choiceRows(columns, buttons, 0, true);
}

function option(label: string, selected: boolean, columns: number, index?: number, maxWidth = 80) {
  return {
    ...selectableOption(fitText(label, Math.max(20, Math.min(maxWidth, columns - 4)) - 6), selected),
    preserveSpacing: true,
    mouseTarget: index === undefined ? undefined : optionTarget(index),
  };
}

const cancel = button('Cancel', 'dismiss');
const back = button('Back', 'dismiss');
const close = button('Close', 'dismiss');
const proceed = button('Continue', 'accept');

export function addCatalogModal({
  step,
  intent = 'add',
  entryIndex = 0,
  name,
  repository,
  mode,
  kind,
  path,
  entries,
  message,
  columns,
}: {
  step: string;
  intent?: 'add' | 'edit';
  entryIndex?: number;
  name: string;
  repository: string;
  mode: 'basic' | 'custom';
  kind: 'skill' | 'agent' | 'instruction';
  path: string;
  entries: Array<{ kind: string; id?: string; path: string }>;
  message: string;
  columns: number;
}) {
  const field = (label: string, value: string) => ({
    text: `${label}: ${value || '…'}▏`,
    color: semantic.selected,
    bold: true,
  });
  const content =
    step === 'name'
      ? [
          field('Catalog name', name),
          ...(message ? [{ text: message, color: semantic.accents.warning }] : []),
          '',
          ...footer(columns, proceed, cancel),
          'ENTER CONTINUES · ESC CANCEL',
        ]
      : step === 'repository'
        ? [
            field('HTTPS GitHub URL', repository),
            ...(message ? [{ text: message, color: semantic.accents.warning }] : []),
            '',
            ...footer(columns, proceed, cancel),
            'ENTER CONTINUES · ESC CANCEL',
          ]
        : step === 'mode'
          ? [
              'Choose catalog setup:',
              ...choiceRows(
                columns,
                ['Basic', 'Custom'].map((label, index) => ({ label, mouseTarget: optionTarget(index) })),
                mode === 'basic' ? 0 : 1,
              ),
              'Basic detects skills, agents, and instructions in common repository paths.',
              'Custom lets you specify other paths explicitly.',
              '',
              ...footer(columns, proceed, cancel),
              '← → CHOOSE · ENTER CONTINUES · ESC CANCEL',
            ]
          : step === 'kind'
            ? [
                'Artifact kind:',
                ...choiceRows(
                  columns,
                  ['skill', 'agent', 'instruction'].map((label, index) => ({
                    label,
                    mouseTarget: optionTarget(index),
                  })),
                  ['skill', 'agent', 'instruction'].indexOf(kind),
                ),
                ...footer(columns, proceed, cancel),
                '← → CHOOSE · ENTER CONTINUES · ESC CANCEL',
              ]
            : step === 'path'
              ? [
                  field('Repository-relative source path', path),
                  kind === 'skill'
                    ? 'Enter a skill folder with SKILL.md or a parent folder containing multiple skills.'
                    : 'Enter a Markdown file or a folder containing multiple artifacts of this kind.',
                  ...(message ? [{ text: message, color: semantic.accents.warning }] : []),
                  ...footer(columns, button('Add entry', 'accept'), cancel),
                  'ENTER ADDS ENTRY · ESC CANCEL',
                ]
              : step === 'entries'
                ? [
                    `Entries configured: ${entries.length}`,
                    ...entries.map((entry, index) =>
                      option(`${entry.kind} ← ${entry.path}`, index === entryIndex, columns, index),
                    ),
                    ...(message ? [{ text: message, color: semantic.accents.warning }] : []),
                    '',
                    ...footer(
                      columns,
                      button('Save', 'accept'),
                      button('Add entry', 'add-entry'),
                      ...(entries.length ? [button('Remove entry', 'remove-entry')] : []),
                      cancel,
                    ),
                    '[ A ] ADD ENTRY · [ DELETE ] REMOVE SELECTED · [ ENTER ] SAVE · [ ESC ] CANCEL',
                  ]
                : step === 'result'
                  ? [message, ...footer(columns, close), 'ENTER / ESC CLOSE']
                  : [message || 'PLEASE WAIT'];
  return modalFrame(
    step === 'result'
      ? `${intent === 'edit' ? 'EDIT' : 'ADD'} CATALOG RESULT`
      : `${intent === 'edit' ? 'EDIT' : 'ADD'} CATALOG`,
    content,
    columns,
    step === 'result' && /Catalog (?:added|updated):/.test(message) ? semantic.accents.success : semantic.selected,
    80,
  );
}

export function removeCatalogModal({
  catalogs,
  state,
  columns,
}: {
  catalogs: Array<{ name: string; repository: string }>;
  state: { step: string; index: number; name: string; message: string; failed: boolean };
  columns: number;
}) {
  const content =
    state.step === 'select'
      ? [
          'Choose a user catalog to remove:',
          ...catalogs.map(({ name, repository }, index) =>
            option(`${name} (${repository})`, index === state.index, columns, index),
          ),
          '',
          ...footer(columns, proceed, cancel),
          '↑↓ SELECT · ENTER CONTINUE · ESC CANCEL',
        ]
      : state.step === 'confirm'
        ? [
            `Remove catalog ${state.name}?`,
            'This removes its local definition and index.',
            'Already-installed artifacts are not removed.',
            '',
            ...footer(columns, back, button('Remove', 'accept', semantic.accents.danger)),
            'Y / ENTER REMOVE · N / ESC BACK',
          ]
        : [
            state.message,
            ...(state.step === 'working' ? ['PLEASE WAIT'] : [...footer(columns, close), 'ENTER / ESC CLOSE']),
          ];
  return modalFrame(
    state.step === 'confirm' ? 'CONFIRM CATALOG REMOVAL' : 'REMOVE CATALOG',
    content,
    columns,
    state.failed
      ? semantic.accents.error
      : state.step === 'result'
        ? semantic.accents.success
        : semantic.accents.warning,
    80,
  );
}
export function refreshCatalogModal({
  state,
  columns,
}: {
  state: {
    step: 'working' | 'result' | 'errors';
    message: string;
    details?: string[];
    failed: boolean;
  };
  columns: number;
}) {
  const content =
    state.step === 'errors'
      ? ['Refresh error details:', ...(state.details ?? []), ...footer(columns, back), 'ENTER / ESC BACK']
      : [
          state.message,
          ...(state.step === 'working'
            ? ['PLEASE WAIT']
            : [
                ...footer(columns, ...(state.failed ? [button('Show details', 'details')] : []), close),
                state.failed ? 'S SHOW DETAILS · ENTER / ESC CLOSE' : 'ENTER / ESC CLOSE',
              ]),
        ];
  return modalFrame(
    state.step === 'errors' ? 'CATALOG REFRESH ERRORS' : 'REFRESH CATALOG',
    content,
    columns,
    state.failed
      ? semantic.accents.error
      : state.step === 'result'
        ? semantic.accents.success
        : semantic.accents.warning,
    80,
  );
}
export function catalogTransferModal({
  action,
  step,
  content,
  message,
  summary,
  choices,
  selectedIndex = 0,
  working,
  columns,
}: {
  action: 'import' | 'export';
  step: 'paste' | 'select' | 'result';
  content: string;
  message: string;
  summary?: {
    added: string[];
    ignored: Array<{ name: string; reason: string }>;
    refreshed: Array<{ name: string; count: number }>;
    refreshFailures: Array<{ name: string; message: string }>;
  };
  choices?: Array<{ name: string; repository: string; existing: boolean; selected: boolean }>;
  selectedIndex?: number;
  working: boolean;
  columns: number;
}) {
  const contentLines = content.split('\n');
  const visibleLines = contentLines.slice(-6);
  const choiceList = choices || [];
  const choiceStart = Math.max(0, Math.min(selectedIndex - 3, choiceList.length - 8));
  const visibleChoices = choiceList.slice(choiceStart, choiceStart + 8);
  const importLines =
    step === 'result' && summary
      ? [
          `Added (${summary.added.length}): ${summary.added.join(', ') || 'none'}`,
          `Ignored (${summary.ignored.length}):`,
          ...summary.ignored.map(({ name, reason }) => `${name}: ${reason}`),
          `Refreshed (${summary.refreshed.length}): ${summary.refreshed.map(({ name, count }) => `${name} · ${count}`).join(', ') || 'none'}`,
          `Refresh failed (${summary.refreshFailures.length}):`,
          ...summary.refreshFailures.map(({ name, message }) => `${name}: ${message}`),
        ]
      : step === 'select'
        ? [
            'Choose which catalogs to import:',
            ...(choiceStart > 0 ? ['…'] : []),
            ...visibleChoices.map((choice, offset) =>
              option(
                `${choice.selected ? '[x]' : '[ ]'} ${choice.name}${choice.existing ? ' · already configured' : ''} · ${choice.repository}`,
                choiceStart + offset === selectedIndex,
                columns,
                working || choice.existing ? undefined : choiceStart + offset,
              ),
            ),
            ...(choiceStart + visibleChoices.length < choiceList.length ? ['…'] : []),
          ]
        : [
            'Paste the JSON catalog configuration below:',
            ...visibleLines.map((line) => `│ ${line}`),
            ...(contentLines.length > visibleLines.length ? ['…'] : []),
          ];
  return modalFrame(
    action === 'import' ? 'IMPORT CATALOGS' : 'EXPORT CATALOGS',
    [
      ...(action === 'import'
        ? importLines
        : step !== 'result'
          ? ['Copy the current catalog configuration to the clipboard?']
          : []),
      ...(message ? [{ text: message, color: semantic.accents.warning }] : []),
      '',
      ...(working
        ? ['PLEASE WAIT']
        : step === 'result'
          ? [...footer(columns, close), 'ENTER / ESC CLOSE']
          : action === 'export'
            ? [...footer(columns, button('Copy', 'accept'), cancel), 'ENTER COPY TO CLIPBOARD · ESC CANCEL']
            : step === 'select'
              ? [
                  ...footer(columns, button('Import', 'transfer'), back),
                  'SPACE/ENTER TOGGLE · CTRL+S IMPORT · ESC BACK',
                ]
              : [
                  ...footer(columns, button('Review', 'transfer'), cancel),
                  'CTRL+S REVIEW · ENTER NEW LINE · ESC CANCEL',
                ]),
    ],
    columns,
    semantic.selected,
    80,
  );
}
export function catalogPresetModal({
  presets,
  index,
  columns,
}: {
  presets: readonly { name: string; repository: string }[];
  index: number;
  columns: number;
}) {
  return modalFrame(
    'ADD CATALOG PRESET',
    [
      'Choose a catalog preset:',
      ...presets.map(({ name, repository }, presetIndex) =>
        option(`${name} · ${repository}`, presetIndex === index, columns, presetIndex, 88),
      ),
      '',
      ...footer(columns, button('Add', 'accept'), cancel),
      '↑↓ SELECT · ENTER ADD · ESC CANCEL',
    ],
    columns,
    semantic.selected,
    88,
  );
}
