import { Text as InkText, useInput } from 'ink';
import { createElement as h, Fragment } from 'react';

import { Busy, Dialog, DialogFrame, DialogLayout, dialogWidth, sleepingCat, useAnimationFrame } from './dialog.js';
import { Text } from './primitives.js';
import { useTerminalSize } from './size-gate.js';
import { DASHBOARD_THEME } from './theme.js';

const { semantic } = DASHBOARD_THEME;
const { background, foreground } = semantic.modal;

const isClosing = (input, key) => key.return || key.escape || input === ' ';

// A dialog without buttons. The one that opens it handles its keys.
function Notice({ title, tone, width, hint, children }) {
  const { columns } = useTerminalSize();
  const outer = dialogWidth(width, columns);
  return h(DialogLayout, { width }, h(DialogFrame, { title, tone, width: outer, hint }, children));
}

function Line({ color = foreground, bold, children }) {
  return h(InkText, { color, bold, backgroundColor: background }, children);
}

const lines = (texts) => texts.map((text, index) => h(Text, { key: index }, text));

// The workspace could not be read, so there is nothing to show. Ctrl+C quits from everywhere.
function FailedWorkspace({ error, onExit }) {
  useInput((input) => {
    if (input.toLocaleLowerCase() === 'q') onExit();
  });
  return h(
    Notice,
    { title: 'COULD NOT LOAD WORKSPACE', tone: 'danger', width: 64 },
    lines([error.message, 'Press Q or Ctrl+C to quit.']),
  );
}

function LoadingWorkspace({ onExit }) {
  useInput((input) => {
    if (input.toLocaleLowerCase() === 'q') onExit();
  });
  return h(Busy, null, 'Loading inventory and catalogs...');
}

const scopeNames = { Project: ['project'], Home: ['user'], 'Project and Home': ['project', 'user'] };

function OutdatedWorkspace({ outdated, onExit }) {
  const scopes = [...new Set(outdated.flatMap(({ label }) => scopeNames[label] ?? []))];
  const affected = scopes.length === 2 ? 'project and user inventories' : `${scopes[0]} inventory`;
  useInput((_input, key) => {
    if (key.return || key.escape) onExit();
  });
  return h(
    Notice,
    { title: 'INVENTORY MIGRATION REQUIRED', tone: 'warning', width: 96, hint: 'ENTER / ESC TO EXIT' },
    h(Line, { color: semantic.warning, bold: true }, `Migration is required for the ${affected}.`),
    scopes.map((scope) =>
      h(
        Line,
        { key: scope, color: scope === 'user' ? semantic.selected : foreground, bold: true },
        `${scope.toUpperCase()} inventory needs migration.`,
      ),
    ),
    lines(['', 'Run this from the current project directory:']),
    h(Line, { color: semantic.selected, bold: true }, 'npx --yes @grasdouble/kitia migrate --apply'),
    lines([
      'It checks project and home inventories, skipping ones already current.',
      'Restart the dashboard after migration.',
      '',
    ]),
    h(Line, { color: semantic.selected, bold: true }, '[ EXIT DASHBOARD ]'),
  );
}

const stops = {
  loading: LoadingWorkspace,
  refreshing: () => h(Busy, null, 'Refreshing inventory...'),
  failed: FailedWorkspace,
  outdated: OutdatedWorkspace,
};

// What keeps the dashboard from being used: a wait, or a workspace that cannot be read as it is.
export function WorkspaceStop({ phase, ...props }) {
  return h(stops[phase], props);
}

const changelog = (version) =>
  `https://github.com/grasdouble/Kitia/blob/main/packages/kitia/CHANGELOG.md#${version.replaceAll('.', '')}`;

function VersionText({ installed, latest }) {
  return lines([
    'A newer version of Kitia is available.',
    '',
    `Installed: ${installed}`,
    `Available: ${latest}`,
    '',
    'Changelog for this version:',
    changelog(latest),
    '',
  ]);
}

const manualUpdate =
  'If self-update is unavailable, use your original installer or rerun npx or pnpm dlx with @grasdouble/kitia@latest.';

function CheckingInstallation() {
  return h(Text, null, `${sleepingCat(useAnimationFrame())}  Checking the global installation…`);
}

function VersionInformation({ notice, installed, dismiss }) {
  useInput((input, key) => {
    if (isClosing(input, key)) dismiss();
  });
  return h(
    Notice,
    { title: 'NEW VERSION AVAILABLE', tone: 'success', width: 76, hint: 'ENTER / ESC CLOSE' },
    h(VersionText, { installed, latest: notice.latest }),
    notice.checking ? h(CheckingInstallation) : h(Text, null, manualUpdate),
  );
}

function VersionOffer({ notice, installed, dismiss, requestUpdate }) {
  return h(
    Dialog,
    {
      title: 'NEW VERSION AVAILABLE',
      tone: 'success',
      width: 76,
      kind: 'confirm',
      question: { space: true, bounded: true },
      sideways: true,
      declines: false,
      closeLabel: 'Later',
      actions: [{ label: 'Update', shortcut: 'u', onActivate: requestUpdate }],
      hint: 'U UPDATE · ENTER SELECT · ESC CLOSE',
      onClose: dismiss,
    },
    h(VersionText, { installed, latest: notice.latest }),
    h(
      Text,
      null,
      `Update the global installation with ${notice.manager}. The dashboard reopens after a successful update.`,
    ),
  );
}

export function VersionNotice(props) {
  return h(Fragment, null, h(props.notice.manager ? VersionOffer : VersionInformation, props));
}
