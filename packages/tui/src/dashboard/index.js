import { createDashboardWorkspace, restartDashboardCommand } from '@grasdouble/kitia-node-adapters/dashboard';
import { createDashboard } from '@grasdouble/kitia-react-ui/dashboard';
import { Box, render } from 'ink';
import { createElement as h } from 'react';

import { renderCatalogManager } from '../catalog-management/index.js';
import { renderCatalogList } from '../catalogs/index.js';
import { renderSourceInspection } from '../source-inspection/index.js';
import { DetailMetadata, InventorySummary, NavigationBar, ShortcutPanel } from './chrome.js';
import { createTerminalPointer, PointerProvider } from './pointer.js';
import * as primitives from './primitives.js';
import { Brand, DetailsPane, ResourceList, ResourceRow, Workspace } from './workspace.js';

export async function launchDashboard(options, createViews) {
  const { stdin = process.stdin, stdout = process.stdout, stderr = process.stderr } = options;
  const workspace = createDashboardWorkspace(options);
  const extensions = createViews(workspace.context);
  const Dashboard = createDashboard({
    ...primitives,
    Brand,
    NavigationBar,
    ShortcutPanel,
    DetailMetadata,
    Workspace,
    DetailsPane,
    InventoryLayout: { DetailsPane, ResourceList, ResourceRow, Workspace, Summary: InventorySummary },
    CatalogList: renderCatalogList,
    CatalogManager: renderCatalogManager,
    Inspection: renderSourceInspection,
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
          Box,
          { ref: frame, flexDirection: 'column' },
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
        exitOnCtrlC: true,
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
