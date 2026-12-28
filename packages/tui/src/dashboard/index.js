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
import { Busy, Dialog } from './dialog.js';
import { DashboardGuide } from './guide.js';
import { DashboardTabs } from './navigation.js';
import { VersionNotice, WorkspaceStop } from './notices.js';
import { createTerminalPointer, PointerProvider } from './pointer.js';
import * as primitives from './primitives.js';
import { useSettledFrames } from './settled-frames.js';
import { SizeGate } from './size-gate.js';
import { Brand, DetailsPane, Workspace } from './workspace.js';

function Screen({ frame, children }) {
  useSettledFrames(frame);
  return h(Box, { ref: frame, flexDirection: 'column' }, h(SizeGate, null, children));
}

export async function launchDashboard(options, createViews) {
  const { stdin = process.stdin, stdout = process.stdout, stderr = process.stderr } = options;
  // Git asks for credentials on the controlling terminal, over the dashboard drawn there.
  process.env.GIT_TERMINAL_PROMPT = '0';
  const workspace = createDashboardWorkspace(options);
  const extensions = createViews(workspace.context);
  const Dashboard = createDashboard({
    ...primitives,
    Busy,
    Dialog,
    Brand,
    Guide: DashboardGuide,
    VersionNotice,
    WorkspaceStop,
    terminalLayout: true,
    DashboardTabs,
    Workspace,
    DetailsPane,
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
  try {
    const ui = render(
      h(
        PointerProvider,
        { value: pointer?.regions },
        h(
          Screen,
          { frame },
          h(Dashboard, {
            actions: workspace.actions,
            onExit: () => ui.unmount(),
            onUpdateRequested: () => ui.unmount(),
          }),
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
      },
    );
    await ui.waitUntilExit();
  } finally {
    pointer?.close();
    workspace.close();
  }
  const apply = workspace.takeUpdate();
  if (!apply) return 0;
  stdout.write('Kitia dashboard is closed. Updating Kitia.\n');
  const entry = await apply();
  stdout.write('Kitia is up to date. Restarting the dashboard.\n');
  return restartDashboardCommand(entry, ['dashboard']);
}
