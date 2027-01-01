import { createElement as h, useEffect, useMemo, useState } from 'react';

import { createInstalledDashboardView, initialInventoryView } from './inventory.js';
import { useDashboardResource } from './state.js';
import { createWorkspace, otherScope } from './workspace.js';

export { initialInventoryView } from './inventory.js';

function useFirstRun(session, setGuide) {
  useEffect(() => {
    if (session?.firstRun) setGuide(0);
  }, [session, setGuide]);
}

// Tells the version as soon as it is known, then whether it can be installed from here.
function useVersionNotice(actions) {
  const available = useDashboardResource(actions.availableVersion);
  const status = useDashboardResource(actions.checkVersion);
  const [closed, setClosed] = useState(false);
  const known = status.value ?? (available.value && { ...available.value, checking: true });
  const version = closed ? undefined : known;
  return { notice: version?.status === 'update' ? version : undefined, dismiss: () => setClosed(true) };
}

function makeCatalogActions(actions, refresh) {
  const mutate = (method, body) =>
    Promise.resolve(actions[method](body)).then((result) => {
      refresh();
      return result;
    });
  return {
    onAdd: (definition) => mutate('catalogAdd', definition),
    onAddPreset: (id) => mutate('catalogPreset', { id }),
    onEdit: (id, changes) => mutate('catalogEdit', { id, changes }),
    onRemove: (id) => mutate('catalogRemove', { id }),
    onRefresh: (id) => mutate('catalogRefresh', { id }),
    onRefreshAll: () => mutate('catalogRefreshAll'),
    onImportConfiguration: (configuration) => mutate('catalogImport', configuration),
    onExportConfiguration: () => actions.catalogExport(),
    onCopyConfiguration: actions.copyText,
  };
}

function catalogCountNotice(scopes = []) {
  if (!scopes.length) return null;
  const labels = scopes.map((scope) => (scope === 'project' ? 'Project' : 'User')).join(' and ');
  const status = scopes.length === 1 ? 'partial' : 'unavailable';
  return `Installation counts are ${status}: could not read the ${labels} installation inventory.`;
}

// The installation tallies above the catalogs.
function scopedInventories(scope, current, other) {
  const [project, user] = scope === 'project' ? [current, other] : [other, current];
  return { project: project?.resources, user: user?.resources };
}

function inventoriesByScope(scope, current, other) {
  const read = ({ value, error }) => ({ resources: value?.resources, error });
  return { [scope]: read(current), [otherScope(scope)]: read(other) };
}

// The catalogs `listed` with the workspace are shown while their repositories are checked.
function useCatalogs(actions, revision, listed) {
  const checked = useDashboardResource(actions.catalogs, revision, { keepValue: true });
  const early = checked.loading ? listed : undefined;
  return { error: checked.error, loading: checked.loading && !early, value: early ?? checked.value };
}

// One choice for every page: whether the details of the selection are shown.
function sharedDetails([view, setView]) {
  return {
    showDetails: view.showDetails,
    toggleDetails: () => setView((value) => ({ ...value, showDetails: !value.showDetails })),
  };
}

function createCatalogsPage({ Box, Text, Busy, CatalogManager, Enabled }) {
  return function CatalogsPage({ actions, revision, refresh, active, listed, go, scope, current, other, view }) {
    const result = useCatalogs(actions, revision, listed);
    const callbacks = useMemo(() => makeCatalogActions(actions, refresh), [actions, refresh]);
    const interactive = active && !result.loading;
    if (result.error) return h(Text, null, result.error.message);
    const notice = catalogCountNotice(result.value?.installedCountUnavailableScopes);
    return h(
      Box,
      { inventory: true },
      result.loading ? h(Busy, null, 'Loading catalogs…') : null,
      notice ? h(Text, null, notice) : null,
      result.value
        ? h(
            Enabled,
            { active: interactive },
            h(CatalogManager, {
              ...result.value,
              ...callbacks,
              ...sharedDetails(view),
              active: interactive,
              onBack: () => go('inventory'),
              inventory: scopedInventories(scope, current, other),
            }),
          )
        : null,
    );
  };
}

// The catalogs are read with the workspace, before this page opens.
function createBrowsePage({ Box, CatalogList }) {
  return function BrowsePage({
    browse,
    operations,
    active,
    current,
    other,
    scope,
    go,
    view,
    message,
    pluginInventory,
  }) {
    const { resources, pluginGroups, catalogs } = browse.value;
    const [chosen, select] = useState();
    return h(
      Box,
      { inventory: true },
      h(CatalogList, {
        resources,
        pluginGroups,
        catalogs,
        title: 'ADD FROM CATALOG',
        onBack: () => go('inventory'),
        inventory: { current: current?.resources, other: other?.resources, scope },
        operations,
        message,
        pluginInventory,
        ...sharedDetails(view),
        active,
        selected: chosen ?? resources[0] ?? pluginGroups[0],
        onSelect: (_id, item) => select(item),
        onInstall: (item) => (item.offers ? operations.nativeInstall(item) : operations.install(item)),
      }),
    );
  };
}

function sourceIdentity(resource) {
  return resource.sourceKey ?? resource.key ?? resource.offers?.[0]?.key;
}

// A response only replaces the dialog that asked for it: closing it or opening another one drops the result.
function openPending(setDialog, request) {
  const pending = { ...request, loading: true };
  setDialog(pending);
  return (result) =>
    setDialog((current) => (current === pending ? { ...pending, ...result, loading: false } : current));
}

async function openPrepared(setDialog, request, prepare) {
  const settle = openPending(setDialog, request);
  try {
    settle(await prepare());
  } catch (error) {
    settle({ error });
  }
}

function workspaceOperations({ actions, scope, setDialog, NativeInstall, Contribution }) {
  // A revision is chosen first. `purpose` is what the choice is for.
  const chooseFrom = (resource, purpose) =>
    openPrepared(setDialog, { mode: 'revisions', resource, purpose }, async () => ({
      revisions: await actions.history({ id: sourceIdentity(resource) }),
    }));
  return {
    preview: (resource) =>
      openPrepared(setDialog, { mode: 'local', resource, scope }, async () => ({
        inspection: await actions.localInspection({ id: resource.key, scope }),
      })),
    previewSource: (resource, ref) =>
      openPrepared(setDialog, { mode: 'source', resource, ref }, async () => ({
        inspection: await actions.sourceInspection({ id: sourceIdentity(resource), ref }),
      })),
    history: (resource) => chooseFrom(resource, 'update'),
    browseHistory: (resource) => chooseFrom(resource, resource.offers ? 'preview' : 'install'),
    // A source that the page has read itself.
    showInspection: (resource, inspection) => setDialog({ mode: 'source', resource, inspection }),
    install: (resource, ref) => setDialog({ mode: 'options', resource, ref }),
    change(operation, resource, ref) {
      const id = operation === 'update' ? resource.sourceKey : resource.key;
      const payload = { id, installedId: resource.key, scope, ref, operation };
      setDialog({ mode: 'change', change: { operation, resource, payload } });
    },
    bulk: (resources) => setDialog({ mode: 'bulk', resources, scope }),
    nativeInstall: (resource) => setDialog({ mode: 'native', resource, Component: NativeInstall }),
    contribute: (resource) => setDialog({ mode: 'contribution', resource, scope, Component: Contribution }),
  };
}

// After a change, the wait lasts until the resources are read again, then the result goes to the details of the page.
// The reason of a failure goes there too.
function bulkHandlers({ dialog, setDialog, refreshThen, setUpdateNotice }) {
  return {
    onStart: () => setUpdateNotice(null),
    onDone: (notice) =>
      refreshThen(() => {
        setUpdateNotice({ ...notice, scope: dialog.scope });
        setDialog(null);
      }),
  };
}

function changeHandlers({ setDialog, refreshThen, setMessage }, close) {
  return {
    onStart: () => setMessage(''),
    onClose: close,
    onFailed: setMessage,
    onDone: (message) =>
      refreshThen(() => {
        setMessage(message);
        setDialog(null);
      }),
  };
}

function chooseRevision(operations, { purpose, resource }, ref) {
  if (purpose === 'update') return operations.change('update', resource, ref);
  if (purpose === 'preview') return operations.previewSource(resource, ref);
  return operations.install(resource, ref);
}

function createModal({ BulkUpdate, InstallOptions, ChangeDialog, RevisionChooser, SourcePreview }) {
  const extension = ({ dialog, refreshPlugins }, close) =>
    h(dialog.Component, {
      resource: dialog.resource,
      scope: dialog.scope,
      onBack: close,
      onChanged: refreshPlugins,
    });
  const preview = ({ dialog }, close) => h(SourcePreview, { dialog, onBack: close });
  const views = {
    bulk: ({ dialog, actions, ...props }) =>
      h(BulkUpdate, { ...dialog, ...bulkHandlers({ dialog, ...props }), actions }),
    options: ({ dialog, actions, roots, scope, inventories, ...props }, close) =>
      h(InstallOptions, {
        ...dialog,
        ...changeHandlers(props, close),
        roots,
        initialScope: dialog.resource.sourceKey ? scope : 'user',
        actions,
        inventories,
      }),
    change: ({ dialog, actions, ...props }, close) =>
      h(ChangeDialog, { ...changeHandlers(props, close), actions, change: dialog.change }),
    revisions: ({ dialog, operations }, close) =>
      h(RevisionChooser, {
        ...dialog,
        updates: dialog.purpose === 'update',
        onBack: close,
        onSelect: (ref) => chooseRevision(operations, dialog, ref),
      }),
    native: extension,
    contribution: extension,
    local: preview,
    source: preview,
  };
  return function WorkspaceModal(props) {
    return views[props.dialog.mode](props, () => props.setDialog(null));
  };
}

function installedTotal(current, other) {
  return (current.value?.resources.length ?? 0) + (other.value?.resources.length ?? 0);
}

// What is told above the installed resources. An unreadable installation inventory is told once, for its scope.
function inventoryProblems({ phase, error, current, other }, migrations) {
  return {
    error: current.error,
    otherError: other.error,
    refreshError: phase === 'ready' ? error : undefined,
    migrationError: current.error || other.error ? undefined : migrations.error,
  };
}

const outdatedInventories = ({ value = [] }) => value.filter(({ state }) => !['current', 'missing'].includes(state));

// Reads the workspace again, then calls `finish` once it is there.
function useRefreshThen({ settled }, revision, refresh) {
  const [awaited, wait] = useState(null);
  useEffect(() => {
    if (!awaited || !settled || revision <= awaited.revision) return;
    wait(null);
    awaited.finish();
  }, [awaited, revision, settled]);
  return (finish) => {
    wait({ finish, revision });
    refresh();
  };
}

// What covers the page before anything else: a wait, or a workspace that cannot be used.
function workspaceStop({ phase, error, settled }, migrations, refreshing) {
  if (phase !== 'ready') return { phase, error };
  if (refreshing && !settled) return { phase: 'refreshing' };
  const outdated = outdatedInventories(migrations);
  return outdated.length ? { phase: 'outdated', outdated } : undefined;
}

// The state of the dashboard and what its pages and dialogs do. The host draws them with its components.
export function createDashboard(components) {
  const {
    Box,
    Text,
    Enabled,
    Frame,
    Overlay,
    Brand,
    DashboardTabs,
    Guide,
    VersionNotice,
    WorkspaceStop,
    Marketplace,
    NativeInstall,
    Contribution,
    pluginInventory,
  } = components;
  const pages = {
    inventory: createInstalledDashboardView(components),
    catalogs: createCatalogsPage(components),
    browse: createBrowsePage(components),
    marketplace: Marketplace,
  };
  const Modal = createModal(components);
  const useWorkspace = createWorkspace(pluginInventory);
  return function Dashboard({ actions, onExit, onUpdateRequested }) {
    const [page, go] = useState('inventory');
    const [marketplaceVisit, visitMarketplace] = useState(0);
    const [scope, switchScope] = useState('user');
    const [revision, advance] = useState(0);
    const [pluginRevision, advancePlugins] = useState(0);
    const [guide, setGuide] = useState(null);
    const [dialog, setDialog] = useState(null);
    const [message, setMessage] = useState('');
    const [updateNotice, setUpdateNotice] = useState(null);
    const [maintenanceError, setMaintenanceError] = useState(null);
    const inventoryView = useState(initialInventoryView);
    const session = useDashboardResource(actions.session);
    const { version, roots = {} } = session.value ?? {};
    const workspace = useWorkspace(actions, scope, revision, pluginRevision);
    const { current, other } = workspace;
    const migrations = useDashboardResource(actions.migrations);
    const refresh = () => advance((value) => value + 1);
    const refreshThen = useRefreshThen(workspace, revision, refresh);
    const refreshPlugins = () => advancePlugins((value) => value + 1);
    const [refreshed, markRefreshed] = useState(-1);
    const stop = workspaceStop(workspace, migrations, refreshed === revision);
    const operations = workspaceOperations({ actions, scope, setDialog, NativeInstall, Contribution });
    const { notice, dismiss } = useVersionNotice(actions);
    useFirstRun(session.value, setGuide);
    const { showingGuide, visibleNotice, active } = coverOf({ guide, stop, dialog, notice });
    const visiblePage = showingGuide ? guidePages[guide] : page;
    const closeGuide = () => {
      setGuide(null);
      go('inventory');
    };
    const requestUpdate = async () => {
      try {
        await actions.requestUpdate();
        dismiss();
        onUpdateRequested();
      } catch (error) {
        setMaintenanceError(error);
        dismiss();
      }
    };
    return h(
      Frame,
      { page: visiblePage, highlighted: showingGuide },
      h(
        Enabled,
        { active },
        h(
          Box,
          null,
          h(Brand, { label: brandLabel(version) }),
          h(DashboardTabs, {
            page: visiblePage,
            installed: installedTotal(current, other),
            onCatalog: () => go('inventory'),
            onMarketplace: () => {
              visitMarketplace((visit) => visit + 1);
              go('marketplace');
            },
            onGuide: () => setGuide(0),
            onExit,
          }),
        ),
      ),
      [session.error, maintenanceError].filter(Boolean).map((error) => h(Text, { key: error.message }, error.message)),
      h(
        Enabled,
        { active },
        h(pages[visiblePage], {
          key: marketplaceVisit,
          actions,
          operations,
          revision,
          refresh,
          refreshPlugins,
          reload: () => {
            markRefreshed(revision + 1);
            refresh();
          },
          current: current.value,
          other: other.value,
          ...inventoryProblems(workspace, migrations),
          view: inventoryView,
          active,
          go,
          scope,
          switchScope,
          message,
          updateNotice,
          browse: workspace.browse,
          listed: workspace.listed,
          pluginInventory: workspace.pluginInventory,
        }),
      ),
      h(
        Overlay,
        {
          mode: showingGuide ? 'guide' : dialog?.mode,
          // Tells a preview that has its files from one that waits or failed, which leaves the page in view.
          ready: Boolean(dialog?.inspection?.files.length),
          version,
          Brand,
        },
        showingGuide ? h(Guide, { step: guide, onStep: setGuide, onClose: closeGuide }) : null,
        stop ? h(WorkspaceStop, { ...stop, onExit }) : null,
        visibleNotice ? h(VersionNotice, { notice, installed: version, dismiss, requestUpdate }) : null,
        dialog
          ? h(Modal, {
              dialog,
              actions,
              setDialog,
              setMessage,
              setUpdateNotice,
              refreshThen,
              refreshPlugins,
              roots,
              scope,
              inventories: inventoriesByScope(scope, current, other),
              operations,
            })
          : null,
      ),
    );
  };
}

const brandLabel = (version) => (version ? `Kitia ${version}` : 'Kitia');

// The page that each step of the guide presents.
const guidePages = ['inventory', 'browse', 'catalogs'];

// Only one thing covers the page: what stops the dashboard, then the guide, a dialog and the notice of a new version.
function coverOf({ guide, stop, dialog, notice }) {
  const showingGuide = guide !== null && !stop;
  const covered = Boolean(stop || showingGuide || dialog);
  const visibleNotice = !covered && Boolean(notice);
  return { showingGuide, visibleNotice, active: !covered && !visibleNotice };
}
