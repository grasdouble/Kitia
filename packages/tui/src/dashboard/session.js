import { matchesLicense } from '@grasdouble/kitia-domain/catalogs';
import { createDashboard } from '@grasdouble/kitia-react-ui/dashboard';
import { Box, render } from 'ink';
import { createElement as h, useMemo } from 'react';

import { createCatalogManagementScreen } from '../catalog-management/index.js';
import { createCatalogBrowser } from '../catalogs/index.js';
import { ContributionScreen } from '../contributions/screen.js';
import { BulkUpdate } from '../installations/bulk.js';
import { ChangeDialog, InstallOptions } from '../installations/dialogs.js';
import { presentInventory } from '../inventory/entries.js';
import { InventoryScreen } from '../inventory/screen.js';
import { CatalogPluginInstall } from '../plugins/install.js';
import { createMarketplacePage } from '../plugins/marketplace.js';
import { SourcePreview } from '../source-inspection/index.js';
import { RevisionChooser } from '../source-inspection/revisions.js';
import { usePastesApart } from './dialog-keys.js';
import { Busy } from './dialog.js';
import { DashboardGuide } from './guide.js';
import { DashboardTabs } from './navigation.js';
import { VersionNotice, WorkspaceStop } from './notices.js';
import { createTerminalPointer, PointerProvider } from './pointer.js';
import { Box as DashboardBox, Enabled, Frame, Overlay, Text } from './primitives.js';
import { useSettledFrames } from './settled-frames.js';
import { createShownFrames, ShownFrames } from './shown-frames.js';
import { SizeGate } from './size-gate.js';
import { HostStatements } from './statements.js';
import { createTitleMotion, TitleMotion } from './title-motion.js';
import { Brand } from './workspace.js';

function Screen({ frame, children }) {
  useSettledFrames(frame);
  usePastesApart();
  return h(Box, { ref: frame, flexDirection: 'column' }, h(SizeGate, null, children));
}

function contributionRequest({ kind, id, managed, catalog }, scope) {
  return managed ? { kind, id, scope, mode: 'installed', catalog } : { kind, id, scope, mode: 'unmanaged' };
}

function createViews(marketplace, contributions) {
  const { marketplaceClients } = marketplace;
  const Contribution = ({ resource, scope, onBack }) => {
    const request = useMemo(() => contributionRequest(resource, scope), [resource, scope]);
    return h(ContributionScreen, { actions: contributions, request, onBack });
  };
  const NativeInstall = ({ resource, onBack, onChanged }) =>
    h(CatalogPluginInstall, { marketplaceClients, group: resource, onBack, onChanged });
  return { ...createMarketplacePage({ ...marketplace, contributions }), NativeInstall, Contribution };
}

function untilAborted(signal, stop) {
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop, { once: true });
  return () => signal?.removeEventListener('abort', stop);
}

// Draws the dashboard on `io` until the user leaves or `signal` aborts. This module does no I/O of its own, so that a
// browser can run it too: `host` supplies the `actions` of the workspace, the `marketplace` ports of the plugin clients,
// and the `contributions`. Its `statements` replace those of Kitia where it does not do what they say. `titleInterval` is
// the time between two colors of the title, and `titleRest` how long the title moves after the last key or click, in
// milliseconds. `reportsCursor` tells that the terminal is known to report the place of its cursor: no question is then
// answered before it does, however long that takes. `holdInput` keeps what the terminal still sends once Ink has given it
// back from the screen, and then gives it back again.
export async function drawDashboard(io, host) {
  const { stdin, stdout, stderr, signal, titleInterval, titleRest, reportsCursor, patchConsole = false } = io;
  const { holdInput = (held) => stdin.setRawMode(held) } = io;
  const { actions, marketplace, contributions, statements } = host;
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
    matchesLicense,
    CatalogList: createCatalogBrowser(),
    CatalogManager: createCatalogManagementScreen(),
    SourcePreview,
    RevisionChooser,
    InstallOptions,
    ChangeDialog,
    BulkUpdate,
    ...createViews(marketplace, contributions),
  });
  const terminal = stdin.isTTY === true && stdout.isTTY === true;
  const frame = { current: null };
  const title = createTitleMotion({ interval: titleInterval, rest: titleRest });
  const pointer = terminal
    ? createTerminalPointer(stdin, stdout, frame, (column) => frames.reported(column), title.wake)
    : undefined;
  const frames = createShownFrames({
    write: (text) => stdout.write(text),
    received: pointer?.received,
    reports: reportsCursor,
    onShown: pointer?.dropPress,
  });
  const dashboard = h(Dashboard, {
    actions,
    onExit: () => ui.unmount(),
    onUpdateRequested: () => ui.unmount(),
  });
  let ui;
  let release;
  try {
    title.wake();
    ui = render(
      h(
        PointerProvider,
        { value: pointer?.regions },
        h(
          ShownFrames,
          { value: frames },
          h(
            Screen,
            { frame },
            h(
              TitleMotion,
              { value: title },
              statements ? h(HostStatements, { value: statements }, dashboard) : dashboard,
            ),
          ),
        ),
      ),
      {
        stdin: pointer?.input ?? stdin,
        stdout,
        stderr,
        // The frame decides: an open dialog takes Ctrl+C first.
        exitOnCtrlC: false,
        onRender: frames.drawn,
        interactive: terminal,
        alternateScreen: terminal,
        patchConsole,
      },
    );
    release = untilAborted(signal, () => ui.unmount());
    await ui.waitUntilExit();
  } finally {
    release?.();
    await frames.close(holdInput);
    pointer?.close();
    title.stop();
  }
}
