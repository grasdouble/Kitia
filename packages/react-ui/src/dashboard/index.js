import { createElement as h, Fragment, useEffect, useMemo, useState } from 'react';

import { createGettingStartedGuide } from '../onboarding/index.js';
import { createInstalledDashboardView, initialInventoryView } from './inventory.js';
import { applyReview, beginReview, createInstallOptions, createReviewDialog } from './operations.js';
import { useDashboardResource } from './state.js';
import { createTerminalWorkspace, otherScope, useBrowserWorkspace } from './workspace.js';

export { initialInventoryView } from './inventory.js';
export { createMarketplaceDashboard } from './marketplace.js';

function useFirstRun(session, setGuide) {
  useEffect(() => {
    if (session?.firstRun) setGuide(0);
  }, [session, setGuide]);
}

// A terminal tells the version as soon as it is known, then whether it can install it.
function useVersionNotice(actions, terminalLayout) {
  const available = useDashboardResource((terminalLayout && actions.availableVersion) || noListing);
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
  };
}

function catalogCountNotice(scopes = []) {
  if (!scopes.length) return null;
  const labels = scopes.map((scope) => (scope === 'project' ? 'Project' : 'User')).join(' and ');
  const status = scopes.length === 1 ? 'partial' : 'unavailable';
  return `Installation counts are ${status}: could not read the ${labels} installation inventory.`;
}

// A terminal shows its installation tallies above the catalogs.
function scopedInventories(scope, current, other) {
  const [project, user] = scope === 'project' ? [current, other] : [other, current];
  return { project: project?.resources, user: user?.resources };
}

function inventoriesByScope(scope, current, other) {
  const read = ({ value, error }) => ({ resources: value?.resources, error });
  return { [scope]: read(current), [otherScope(scope)]: read(other) };
}

const noListing = () => undefined;

// A terminal has `listed` the catalogs with its workspace, and shows them while their repositories are checked.
function useCatalogs(actions, revision, listed) {
  const checked = useDashboardResource(actions.catalogs, revision, { keepValue: true });
  const early = checked.loading ? listed : undefined;
  return { error: checked.error, loading: checked.loading && !early, value: early ?? checked.value };
}

function terminalCatalogs({ go, scope, current, other, view }) {
  return {
    ...sharedDetails(view),
    onBack: () => go('inventory'),
    inventory: scopedInventories(scope, current, other),
  };
}

function createCatalogsPage({ Box, Text, Busy = Text, CatalogManager, Enabled, terminalLayout }) {
  return function CatalogsPage({ actions, revision, refresh, active, listed, ...props }) {
    const result = useCatalogs(actions, revision, listed);
    const callbacks = useMemo(() => makeCatalogActions(actions, refresh), [actions, refresh]);
    const interactive = active && !result.loading;
    if (result.error) return h(Text, { role: 'alert' }, result.error.message);
    const notice = catalogCountNotice(result.value?.installedCountUnavailableScopes);
    return h(
      Box,
      { inventory: terminalLayout },
      result.loading ? h(Busy, { role: 'status' }, 'Loading catalogs…') : null,
      notice ? h(Text, { role: 'alert' }, notice) : null,
      result.value
        ? h(
            Enabled,
            { active: interactive },
            h(CatalogManager, {
              ...result.value,
              ...callbacks,
              active: interactive,
              ...(terminalLayout ? terminalCatalogs(props) : null),
            }),
          )
        : null,
    );
  };
}

function browseDetails({ Box, Heading, Text, Action, DetailsPane = Box }, resource, operations) {
  if (!resource) return null;
  const { name, description = '', kind = 'plugin', catalog = resource.offers?.[0]?.catalog } = resource;
  return h(
    DetailsPane,
    DetailsPane === Box ? null : { className: 'dashboard-resource-details', label: 'Details' },
    h(Heading, null, 'Details'),
    h(Text, null, `${name} · ${kind} · ${catalog ?? ''}`),
    h(Text, null, description),
    h(
      Box,
      { controls: 'details' },
      h(Action, { label: 'Preview / audit', shortcut: 'p', onActivate: () => operations.previewSource(resource) }),
      h(Action, { label: 'Revisions', shortcut: 'v', onActivate: () => operations.browseHistory(resource) }),
    ),
  );
}

const pageAlerts = (Text, messages) => messages.map((message) => h(Text, { key: message, role: 'alert' }, message));

function firstBrowseResource(result, Workspace) {
  if (Workspace !== Fragment) return result.resources[0] ?? result.pluginGroups?.[0];
}

// One choice for every page of a terminal: whether the details of the selection are shown.
function sharedDetails([view, setView]) {
  return {
    showDetails: view.showDetails,
    toggleDetails: () => setView((value) => ({ ...value, showDetails: !value.showDetails })),
  };
}

// A terminal draws the details of the selection itself.
function terminalBrowse({ current, other, scope, go, view, ...props }) {
  return {
    title: 'ADD FROM CATALOG',
    onBack: () => go('inventory'),
    inventory: { current: current?.resources, other: other?.resources, scope },
    operations: props.operations,
    message: props.message,
    pluginInventory: props.pluginInventory,
    ...sharedDetails(view),
  };
}

function createBrowsePage(primitives) {
  const { Box, Text, Busy = Text, CatalogList, Workspace = Fragment, terminalLayout } = primitives;
  // A terminal tells these in its inventory.
  const reported = terminalLayout ? () => [] : ({ errors }) => errors;
  return function BrowsePage(props) {
    const { actions, revision, operations, active, browse } = props;
    // A terminal reads the catalogs with the workspace, before this page opens.
    const read = useDashboardResource(terminalLayout ? noListing : actions.browse, revision);
    const result = browse ?? read;
    const [resource, select] = useState();
    if (result.error) return h(Text, { role: 'alert' }, result.error.message);
    if (!result.value) return h(Busy, { role: 'status' }, 'Loading catalog resources…');
    const selected = resource ?? firstBrowseResource(result.value, Workspace);
    const list = h(CatalogList, {
      ...result.value,
      title: 'Browse resources',
      ...(terminalLayout ? terminalBrowse(props) : null),
      active,
      selected,
      onSelect: (_id, item) => select(item),
      onInstall: (item) => (item.offers ? operations.nativeInstall(item) : operations.install(item)),
    });
    return h(
      Box,
      { inventory: terminalLayout },
      pageAlerts(Text, reported(result.value)),
      terminalLayout ? list : h(Workspace, null, list, browseDetails(primitives, selected, operations)),
    );
  };
}

function sourceIdentity(resource) {
  return resource.sourceKey ?? resource.key ?? resource.offers?.[0]?.key;
}

function createSourcePreview({ Inspection, Dialog, Text, Busy = Text, Action }) {
  return function SourcePreview({ dialog, onBack, onRevisionSelect, onInstall }) {
    const frame = { title: 'Source inspection', onClose: onBack };
    if (dialog.loading) return h(Dialog, frame, h(Busy, { role: 'status' }, 'Loading source…'));
    if (dialog.error) return h(Dialog, frame, h(Text, { role: 'alert' }, dialog.error.message));
    return h(
      Dialog,
      frame,
      h(Inspection, {
        ...dialog.inspection,
        revisions: dialog.revisions,
        title: dialog.mode === 'local' ? 'Installed preview / audit' : 'Source preview / audit',
        onBack,
        onRevisionSelect,
      }),
      onInstall ? h(Action, { label: 'Install this revision', onActivate: onInstall }) : null,
    );
  };
}

function createInspection(primitives) {
  const { SourcePreview = createSourcePreview(primitives) } = primitives;
  return function InspectionDialog({ actions, dialog, setDialog, close, installRevision }) {
    const { resource, ref } = dialog;
    const canInstall = ref && resource.kind !== 'plugin' && !resource.offers;
    return h(SourcePreview, {
      dialog,
      onBack: close,
      onRevisionSelect: (next) => openInspection(actions, { ...dialog, ref: next }, setDialog),
      onInstall: canInstall ? () => installRevision(resource, ref) : undefined,
    });
  };
}

// A response only replaces the dialog that asked for it: closing it or opening another one drops the result.
function openPending(setDialog, request) {
  const pending = { ...request, loading: true };
  setDialog(pending);
  return (result) =>
    setDialog((current) => (current === pending ? { ...pending, ...result, loading: false } : current));
}

async function openInspection(actions, dialog, setDialog) {
  const settle = openPending(setDialog, { ...dialog, inspection: undefined });
  try {
    const local = dialog.mode === 'local';
    const id = local ? dialog.resource.key : sourceIdentity(dialog.resource);
    const [inspection, revisions] = await Promise.all([
      local ? actions.localInspection({ id, scope: dialog.scope }) : actions.sourceInspection({ id, ref: dialog.ref }),
      dialog.mode === 'history' ? actions.history({ id }) : undefined,
    ]);
    settle({ inspection, revisions });
  } catch (error) {
    settle({ error });
  }
}

async function openRevisions(actions, resource, purpose, setDialog) {
  const settle = openPending(setDialog, { mode: 'revisions', resource, purpose });
  try {
    settle({ revisions: await actions.history({ id: sourceIdentity(resource) }) });
  } catch (error) {
    settle({ error });
  }
}

// A terminal chooses a revision first; the browser lists them beside the source. `purpose` is what the choice is for.
function showHistory({ actions, scope, setDialog, RevisionChooser }, resource, purpose) {
  if (RevisionChooser) return openRevisions(actions, resource, purpose, setDialog);
  return openInspection(actions, { mode: 'history', resource, scope }, setDialog);
}

// Asks for a change and applies it: in the dialog of a terminal, or with the shared review.
function requestChange({ actions, scope, setDialog, ChangeDialog }, operation, resource, ref) {
  const id = operation === 'update' ? resource.sourceKey : resource.key;
  const payload = { id, installedId: resource.key, scope, ref };
  if (!ChangeDialog) return beginReview(actions, operation, payload, setDialog);
  setDialog({ mode: 'change', change: { operation, resource, payload: { ...payload, operation } } });
}

// Updates every skill: at once in a terminal, or after the shared review.
function requestBulkUpdate({ actions, scope, setDialog, BulkUpdate }, resources) {
  if (BulkUpdate) return setDialog({ mode: 'bulk', resources, scope });
  const selected = resources.map(({ key, sourceKey }) => ({ id: sourceKey, installedId: key }));
  void beginReview(actions, 'bulk', { resources: selected, scope }, setDialog);
}

function workspaceOperations(context) {
  const { actions, scope, setDialog, NativeInstall, Contribution } = context;
  return {
    preview: (resource) => openInspection(actions, { mode: 'local', resource, scope }, setDialog),
    previewSource: (resource, ref) => openInspection(actions, { mode: 'source', resource, ref }, setDialog),
    history: (resource) => showHistory(context, resource, 'update'),
    browseHistory: (resource) => showHistory(context, resource, resource.offers ? 'preview' : 'install'),
    // A source that the page has read itself.
    showInspection: (resource, inspection) => setDialog({ mode: 'source', resource, inspection }),
    install: (resource, ref) => setDialog({ mode: 'options', resource, ref }),
    change: (operation, resource, ref) => requestChange(context, operation, resource, ref),
    bulk: (resources) => requestBulkUpdate(context, resources),
    nativeInstall: (resource) => setDialog({ mode: 'native', resource, Component: NativeInstall }),
    contribute: Contribution
      ? (resource) => setDialog({ mode: 'contribution', resource, scope, Component: Contribution })
      : undefined,
  };
}

function closeWorkspaceDialog(actions, dialog, setDialog) {
  if (['loading', 'applying'].includes(dialog.phase)) return;
  if (dialog.review?.token) void actions.cancel({ token: dialog.review.token });
  setDialog(null);
}

// What a terminal does after a change: the wait lasts until the resources are read again, then the result goes to the
// details of the page. The reason of a failure goes there too.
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

function createModal(primitives) {
  const InstallOptions = primitives.InstallOptions ?? createInstallOptions(primitives);
  const Review = createReviewDialog(primitives);
  const Inspection = createInspection(primitives);
  const views = {
    bulk: ({ dialog, actions, ...props }) =>
      h(primitives.BulkUpdate, { ...dialog, ...bulkHandlers({ dialog, ...props }), actions }),
    review: ({ dialog, actions, setDialog, refresh, roots }, close) =>
      h(Review, {
        state: dialog,
        roots,
        onContinue: () => applyReview(actions, dialog, setDialog, refresh),
        onClose: close,
      }),
  };
  return function WorkspaceModal(props) {
    const { dialog, actions, setDialog, refresh, refreshPlugins, roots, scope, inventories, operations } = props;
    const close = () => closeWorkspaceDialog(actions, dialog, setDialog);
    const handlers = changeHandlers(props, close);
    if (views[dialog.mode]) return views[dialog.mode](props, close);
    switch (dialog.mode) {
      case 'options':
        return h(InstallOptions, {
          ...dialog,
          roots,
          initialScope: dialog.resource.sourceKey ? scope : 'user',
          ...handlers,
          actions,
          inventories,
          onContinue: (payload) => beginReview(actions, 'install', payload, setDialog),
        });
      case 'change':
        return h(primitives.ChangeDialog, { ...handlers, actions, change: dialog.change });
      case 'revisions':
        return h(primitives.RevisionChooser, {
          ...dialog,
          updates: dialog.purpose === 'update',
          onBack: close,
          onSelect: (ref) => chooseRevision(operations, dialog, ref),
        });
      case 'native':
      case 'contribution':
        return h(dialog.Component, {
          resource: dialog.resource,
          scope: dialog.scope,
          onBack: close,
          onChanged: refreshPlugins,
        });
      default:
        return h(Inspection, { actions, dialog, setDialog, close, installRevision: operations.install });
    }
  };
}

function createVersionNotice({ Dialog, Text, Action }) {
  return function VersionNotice({ notice, dismiss, requestUpdate }) {
    return h(
      Dialog,
      { title: 'Kitia update available', onClose: dismiss, closeLabel: 'Later' },
      h(Text, null, `Kitia ${notice.latest} is available.`),
      notice.manager ? null : h(Text, null, notice.manualUpdate),
      notice.manager ? h(Action, { label: 'Update', onActivate: requestUpdate }) : null,
    );
  };
}

function workspaceNavigation({ Box, Action }, page, go, openGuide, onExit) {
  return h(
    Box,
    { row: true },
    h(Action, { label: 'Catalog', selected: !page.startsWith('market'), onActivate: () => go('inventory') }),
    h(Action, {
      label: 'Marketplace',
      selected: page.startsWith('market'),
      shortcut: page === 'inventory' ? 'm' : undefined,
      onActivate: () => go('marketplace'),
    }),
    h(Action, { label: 'Getting started', shortcut: '?', onActivate: openGuide }),
    page !== 'inventory'
      ? h(Action, {
          label: 'Back to Catalog',
          shortcut: page.startsWith('market') ? 'b' : undefined,
          onActivate: () => go('inventory'),
        })
      : null,
    onExit ? h(Action, { label: 'Quit', shortcut: page === 'inventory' ? 'q' : undefined, onActivate: onExit }) : null,
  );
}

function installedTotal(current, other) {
  return (current.value?.resources.length ?? 0) + (other.value?.resources.length ?? 0);
}

function navigation(primitives, props) {
  const { Box, Heading, Brand, DashboardTabs } = primitives;
  const { version, page, go, onGuide, onExit } = props;
  const label = `Kitia${version ? ` ${version}` : ''}`;
  return h(
    Box,
    null,
    Brand ? h(Brand, { label }) : h(Heading, null, label),
    DashboardTabs ? h(DashboardTabs, props) : workspaceNavigation(primitives, page, go, onGuide, onExit),
  );
}

function workspacePage(pages, page, props) {
  const Page = pages[page];
  return h(Page, props);
}

// What a terminal tells above the installed resources. An unreadable installation inventory is told once, for its scope.
function inventoryProblems({ phase, error, current, other }, migrations) {
  return {
    error: current.error,
    otherError: other.error,
    refreshError: phase === 'ready' ? error : undefined,
    migrationError: current.error || other.error ? undefined : migrations.error,
  };
}

const outdatedInventories = ({ value = [] }) => value.filter(({ state }) => !['current', 'missing'].includes(state));

const nothingStops = () => undefined;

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

// What covers the page of a terminal before anything else: a wait, or a workspace that cannot be used.
function workspaceStop({ phase, error, settled }, migrations, refreshing) {
  if (phase !== 'ready') return { phase, error };
  if (refreshing && !settled) return { phase: 'refreshing' };
  const outdated = outdatedInventories(migrations);
  return outdated.length ? { phase: 'outdated', outdated } : undefined;
}

export function createDashboard(primitives) {
  const {
    Box,
    Dialog,
    Text,
    Action,
    Enabled,
    Marketplace,
    NativeInstall,
    Contribution,
    Frame = Box,
    Overlay = Fragment,
    Guide = createGettingStartedGuide({ Section: Dialog, Text, Action }),
    VersionNotice: Version = createVersionNotice(primitives),
    terminalLayout = false,
  } = primitives;
  const pages = {
    inventory: createInstalledDashboardView(primitives),
    catalogs: createCatalogsPage(primitives),
    browse: createBrowsePage(primitives),
    marketplace: Marketplace,
  };
  const Modal = createModal(primitives);
  const noticeOf = terminalLayout ? () => null : migrationNotice;
  const stopFor = terminalLayout ? workspaceStop : nothingStops;
  const useWorkspace = terminalLayout ? createTerminalWorkspace(primitives.pluginInventory) : useBrowserWorkspace;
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
    const stop = stopFor(workspace, migrations, refreshed === revision);
    const operations = workspaceOperations({
      actions,
      scope,
      setDialog,
      NativeInstall,
      Contribution,
      RevisionChooser: primitives.RevisionChooser,
      ChangeDialog: primitives.ChangeDialog,
      BulkUpdate: primitives.BulkUpdate,
    });
    const { notice, dismiss } = useVersionNotice(actions, terminalLayout);
    useFirstRun(session.value, setGuide);
    const { showingGuide, visibleNotice, active } = coverOf({ guide, stop, dialog, notice });
    const visiblePage = guidePage(terminalLayout && showingGuide, guide, page);
    const closeGuide = () => {
      setGuide(null);
      if (terminalLayout) go('inventory');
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
      { overlay: !active, page: visiblePage, highlighted: showingGuide },
      h(
        Enabled,
        { active },
        navigation(primitives, {
          version,
          page: visiblePage,
          installed: installedTotal(current, other),
          go,
          onCatalog: () => go('inventory'),
          onMarketplace: () => {
            visitMarketplace((visit) => visit + 1);
            go('marketplace');
          },
          onGuide: () => setGuide(0),
          onExit,
        }),
      ),
      noticeOf(Text, migrations),
      pageAlerts(
        Text,
        [session.error, terminalLayout ? undefined : current.error, maintenanceError].flatMap(errorMessage),
      ),
      h(
        Enabled,
        { active },
        workspacePage(pages, visiblePage, {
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
          loading: current.loading,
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
        overlayProps(Overlay, primitives.Brand, showingGuide, dialog, version),
        showingGuide ? h(Guide, { step: guide, onStep: setGuide, onClose: closeGuide }) : null,
        stop ? h(primitives.WorkspaceStop, { ...stop, onExit }) : null,
        visibleNotice ? h(Version, { notice, installed: version, dismiss, requestUpdate }) : null,
        dialog
          ? h(Modal, {
              dialog,
              actions,
              setDialog,
              setMessage,
              setUpdateNotice,
              refresh,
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

const errorMessage = (error) => (error ? [error.message] : []);

function guidePage(guided, guide, page) {
  return guided ? ['inventory', 'browse', 'catalogs'][guide] : page;
}

// `ready` tells a preview that has its files from one that waits or failed, which leaves the page in view.
function overlayProps(Overlay, Brand, guide, dialog, version) {
  if (Overlay === Fragment) return null;
  const mode = guide ? 'guide' : dialog?.mode;
  return { mode, ready: Boolean(dialog?.inspection?.files.length), version, Brand };
}

// Only one thing covers the page: what stops the dashboard, then the guide, a dialog and the notice of a new version.
function coverOf({ guide, stop, dialog, notice }) {
  const showingGuide = guide !== null && !stop;
  const covered = Boolean(stop || showingGuide || dialog);
  const visibleNotice = !covered && Boolean(notice);
  return { showingGuide, visibleNotice, active: !covered && !visibleNotice };
}

function migrationNotice(Text, migrations) {
  if (migrations.error) return h(Text, { role: 'alert' }, migrations.error.message);
  const affected = migrations.value?.filter(({ state }) => !['current', 'missing'].includes(state));
  return affected?.length
    ? h(
        Text,
        { role: 'status' },
        `${affected.map(({ label }) => label).join(', ')} inventory requires attention. Run kitia migrate --dry-run.`,
      )
    : null;
}
