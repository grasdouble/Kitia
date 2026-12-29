import { createDashboardWorkspace, restartDashboardCommand } from '@grasdouble/kitia-node-adapters/dashboard';
import { createDashboard } from '@grasdouble/kitia-react-ui/dashboard';
import { Box, render } from 'ink';
import { createElement as h } from 'react';

import { createCatalogManagementScreen } from '../catalog-management/index.js';
import { createCatalogBrowser } from '../catalogs/index.js';
import { BulkUpdate } from '../installations/bulk.js';
import { ChangeDialog, InstallOptions } from '../installations/dialogs.js';
import { presentInventory } from '../inventory/entries.js';
import { InventoryScreen } from '../inventory/screen.js';
import { SourcePreview } from '../source-inspection/index.js';
import { RevisionChooser } from '../source-inspection/revisions.js';
import { Busy } from './dialog.js';
import { DashboardGuide } from './guide.js';
import { DashboardTabs } from './navigation.js';
import { VersionNotice, WorkspaceStop } from './notices.js';
import { createTerminalPointer, PointerProvider } from './pointer.js';
import { Box as DashboardBox, Enabled, Frame, Overlay, Text } from './primitives.js';
import { useSettledFrames } from './settled-frames.js';
import { SizeGate } from './size-gate.js';
import { Brand, TitleInterval } from './workspace.js';

function Screen({ frame, children }) {
  useSettledFrames(frame);
  return h(Box, { ref: frame, flexDirection: 'column' }, h(SizeGate, null, children));
}

// Git asks for credentials on the controlling terminal, over the dashboard drawn there. Returns what allows it again.
function silenceGitPrompt() {
  const { GIT_TERMINAL_PROMPT } = process.env;
  process.env.GIT_TERMINAL_PROMPT = '0';
  return () => {
    if (GIT_TERMINAL_PROMPT === undefined) delete process.env.GIT_TERMINAL_PROMPT;
    else process.env.GIT_TERMINAL_PROMPT = GIT_TERMINAL_PROMPT;
  };
}

function untilAborted(signal, stop) {
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop, { once: true });
  return () => signal?.removeEventListener('abort', stop);
}

// Runs the dashboard on the given streams until the user leaves or `signal` aborts. Returns the update the user asked
// for, if any: the caller applies it once it has released what it holds. `titleInterval` is the time between two colors
// of the title, in milliseconds.
export async function openDashboard(options, createViews) {
  const { stdin = process.stdin, stdout = process.stdout, stderr = process.stderr, signal, titleInterval } = options;
  const allowGitPrompt = silenceGitPrompt();
  const workspace = createDashboardWorkspace(options);
  const extensions = createViews(workspace.context);
  const Dashboard = createDashboard({
    Box: DashboardBox,
    Text,
    Busy,
    Enabled,
    Frame,
    Overlay,
    Brand,
    Guide: DashboardGuide,
    VersionNotice,
    WorkspaceStop,
    DashboardTabs,
    InventoryScreen,
    presentInventory,
    CatalogList: createCatalogBrowser(),
    CatalogManager: createCatalogManagementScreen(),
    SourcePreview,
    RevisionChooser,
    InstallOptions,
    ChangeDialog,
    BulkUpdate,
    ...extensions,
  });
  const terminal = stdin.isTTY === true && stdout.isTTY === true;
  const frame = { current: null };
  const pointer = terminal ? createTerminalPointer(stdin, stdout, frame) : undefined;
  let release;
  try {
    const ui = render(
      h(
        PointerProvider,
        { value: pointer?.regions },
        h(
          Screen,
          { frame },
          h(
            TitleInterval,
            { value: titleInterval },
            h(Dashboard, {
              actions: workspace.actions,
              onExit: () => ui.unmount(),
              onUpdateRequested: () => ui.unmount(),
            }),
          ),
        ),
      ),
      {
        stdin: pointer?.input ?? stdin,
        stdout,
        stderr,
        // The frame decides: an open dialog takes Ctrl+C first.
        exitOnCtrlC: false,
        interactive: terminal,
        alternateScreen: terminal,
        // What the process logs only lands over the dashboard when both use the terminal of the process.
        patchConsole: stdout === process.stdout,
      },
    );
    release = untilAborted(signal, () => ui.unmount());
    await ui.waitUntilExit();
  } finally {
    release?.();
    pointer?.close();
    workspace.close();
    allowGitPrompt();
  }
  return workspace.takeUpdate();
}

export async function launchDashboard(options, createViews) {
  const { stdout = process.stdout } = options;
  const apply = await openDashboard(options, createViews);
  if (!apply) return 0;
  stdout.write('Kitia dashboard is closed. Updating Kitia.\n');
  const entry = await apply();
  stdout.write('Kitia is up to date. Restarting the dashboard.\n');
  return restartDashboardCommand(entry, ['dashboard']);
}
