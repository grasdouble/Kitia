import { useMemo, useRef } from 'react';

import { useDashboardResource } from './state.js';

export function otherScope(scope) {
  return scope === 'project' ? 'user' : 'project';
}

function useInventory(actions, scope, revision) {
  const request = useMemo(() => ({ scope, sequence: revision }), [scope, revision]);
  return useDashboardResource(actions.inventory, request);
}

// The browser reads the chosen scope and the other one, and shows each as it comes.
export function useBrowserWorkspace(actions, scope, revision) {
  const current = useInventory(actions, scope, revision);
  const other = useInventory(actions, otherScope(scope), revision);
  return { phase: 'ready', current, other };
}

const nothing = () => undefined;
const empty = { value: { resources: [], errors: [] } };

function workspacePhase(workspace, settled) {
  if (workspace) return 'ready';
  return settled ? 'failed' : 'loading';
}

// A terminal reads both scopes, the catalogs and the plugin clients together. It shows nothing until the first read
// ends, then keeps what it has until the next one ends. The plugin clients can be read again alone. Without its catalogs
// a first read failed, and a later one changes nothing.
export function createTerminalWorkspace(pluginInventory = nothing) {
  return function useTerminalWorkspace(actions, scope, revision, pluginRevision) {
    const project = useInventory(actions, 'project', revision);
    const user = useInventory(actions, 'user', revision);
    const browse = useDashboardResource(actions.browse, revision);
    // What Manage Catalog opens with, before it checks the repositories.
    const listed = useDashboardResource(actions.listedCatalogs ?? nothing, revision, { keepValue: true });
    const plugins = useDashboardResource(pluginInventory, `${revision}:${pluginRevision}`, { keepValue: true });
    const latest = useRef(null);
    const settled = ![project, user, browse, listed].some(({ loading }) => loading);
    if (settled && !browse.error) latest.current = { project, user, browse };
    const { [scope]: current = empty, [otherScope(scope)]: other = empty, browse: catalog } = latest.current ?? {};
    return {
      phase: workspacePhase(latest.current, settled),
      settled,
      error: settled ? browse.error : undefined,
      current,
      other,
      browse: catalog,
      listed: listed.value,
      pluginInventory: plugins.error ? null : plugins.value,
    };
  };
}
