import { createDashboard } from '@grasdouble/kitia-react-ui/dashboard';
import { createElement as h } from 'react';
import { createRoot } from 'react-dom/client';

import { renderCatalogManager } from '../catalog-management/index.js';
import { renderCatalogList } from '../catalogs/index.js';
import { renderSourceInspection } from '../source-inspection/index.js';
import * as primitives from './primitives.js';
import { createSessionFetch, workspaceActions } from './transport.js';

export function mountDashboard(container, secret, createViews) {
  const fetcher = createSessionFetch(secret);
  const Dashboard = createDashboard({
    ...primitives,
    CatalogList: renderCatalogList,
    CatalogManager: renderCatalogManager,
    Inspection: renderSourceInspection,
    ...createViews(fetcher),
  });
  const root = createRoot(container);
  root.render(
    h(Dashboard, {
      actions: workspaceActions(fetcher),
      onUpdateRequested() {
        root.render(h('p', { role: 'status' }, 'Kitia is updating. A new session will start in the launch terminal.'));
      },
    }),
  );
}
