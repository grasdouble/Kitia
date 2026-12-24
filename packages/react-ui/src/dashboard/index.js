import { createElement as h, Fragment, useEffect, useMemo, useState } from 'react';

import { createGettingStartedGuide } from '../onboarding/index.js';
import { createInstalledDashboardView, initialInventoryView } from './inventory.js';
import { applyReview, beginReview, createInstallOptions, createReviewDialog } from './operations.js';
import { useDashboardResource } from './state.js';

export { createMarketplaceDashboard } from './marketplace.js';

function projectScopes(scope) {
  return scope === 'project' ? 'user' : 'project';
}

function requestScope(scope, sequence) {
  return { scope, sequence };
}

function useDashboardReads(actions, scope, revision) {
  const current = useMemo(() => requestScope(scope, revision), [scope, revision]);
  const other = useMemo(() => requestScope(projectScopes(scope), revision), [scope, revision]);
  const session = useDashboardResource(actions.session);
  return {
    current: useDashboardResource(actions.inventory, current),
    other: useDashboardResource(actions.inventory, other),
    session,
  };
}

function useFirstRun(session, setGuide) {
  useEffect(() => {
    if (session?.firstRun) setGuide(0);
  }, [session, setGuide]);
}

function useVersionNotice(actions) {
  const status = useDashboardResource(actions.checkVersion);
  const [closed, setClosed] = useState(false);
  const version = closed ? undefined : status.value;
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

const noListing = () => undefined;

// A terminal lists the catalogs at once, then shows what checking their repositories found.
function useCatalogs(actions, revision, terminalLayout) {
  const checked = useDashboardResource(actions.catalogs, revision, { keepValue: true });
  const listed = useDashboardResource((terminalLayout && actions.listedCatalogs) || noListing, revision);
  const early = checked.loading ? listed.value : undefined;
  return { error: checked.error, loading: checked.loading && !early, value: early ?? checked.value };
}

function createCatalogsPage({ Box, Text, Busy = Text, CatalogManager, Enabled, terminalLayout }) {
  return function CatalogsPage({ actions, revision, refresh, active, go, scope, current, other }) {
    const result = useCatalogs(actions, revision, terminalLayout);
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
              onBack: terminalLayout ? () => go('inventory') : undefined,
              inventory: terminalLayout ? scopedInventories(scope, current, other) : undefined,
            }),
          )
        : null,
    );
  };
}

function browseDetails(
  { Box, DetailHeading, Text, Action, DetailsPane, terminalLayout },
  resource,
  operations,
  install,
) {
  if (!resource) return null;
  const controls = h(
    Box,
    { row: terminalLayout, controls: 'details' },
    terminalLayout ? h(Action, { label: 'Install resource', onActivate: () => install(resource) }) : null,
    h(Action, { label: 'Preview / audit', shortcut: 'p', onActivate: () => operations.previewSource(resource) }),
    h(Action, { label: 'Revisions', shortcut: 'v', onActivate: () => operations.browseHistory(resource) }),
  );
  return h(
    DetailsPane ?? Box,
    DetailsPane
      ? {
          className: 'dashboard-resource-details',
          label: 'Details',
          inventory: terminalLayout,
          footer: terminalLayout ? controls : undefined,
        }
      : null,
    h(DetailHeading, null, 'Details'),
    ...browseMetadata(Text, DetailHeading, resource, terminalLayout),
    terminalLayout ? null : controls,
  );
}

function browseMetadata(Text, Heading, resource, terminalLayout) {
  const {
    name,
    description = '',
    kind = 'plugin',
    catalog = resource.offers?.[0]?.catalog,
    licenseSpdx,
    licenseStatus,
  } = resource;
  if (!terminalLayout)
    return [
      h(Text, { key: 'name' }, `${name} · ${kind} · ${catalog ?? ''}`),
      h(Text, { key: 'description' }, description),
    ];
  return [
    h(Text, { key: 'kind' }, kind),
    h(Heading, { key: 'name' }, name),
    h(Text, { key: 'description' }, description),
    h(Heading, { key: 'catalog-label' }, 'CATALOG'),
    h(Text, { key: 'catalog' }, catalog ?? 'Not reported'),
    h(Heading, { key: 'license-label' }, 'LICENSE'),
    h(Text, { key: 'license' }, licenseSpdx ?? licenseStatus ?? 'Not reported'),
  ];
}
function firstBrowseResource(result, Workspace) {
  if (Workspace !== Fragment) return result.resources[0] ?? result.pluginGroups?.[0];
}

function installedInScopes(resource, current, other) {
  return (
    Boolean(resource.key) &&
    [current, other].some((inventory) => inventory?.resources.some(({ sourceKey }) => sourceKey === resource.key))
  );
}

function browseLayout(terminalLayout, renderDetails, back, current, other, scope) {
  if (!terminalLayout) return {};
  return {
    renderDetails,
    onBack: back,
    inventory: { current: current?.resources, other: other?.resources, scope },
  };
}

function createBrowsePage({
  Box,
  Heading,
  DetailHeading = Heading,
  Text,
  Busy = Text,
  Action,
  CatalogList,
  Workspace = Fragment,
  DetailsPane,
  terminalLayout,
}) {
  const details = { Box, DetailHeading, Text, Action, DetailsPane, terminalLayout };
  return function BrowsePage({ actions, revision, operations, active, current, other, go, scope }) {
    const result = useDashboardResource(actions.browse, revision);
    const [resource, select] = useState();
    if (result.loading) return h(Busy, { role: 'status' }, 'Loading catalog resources…');
    if (result.error) return h(Text, { role: 'alert' }, result.error.message);
    const selectedResource = resource ?? firstBrowseResource(result.value, Workspace);
    const install = (item) => (item.offers ? operations.nativeInstall(item) : operations.install(item));
    const renderDetails = (item) => browseDetails(details, item, operations, install);
    const list = h(CatalogList, {
      ...result.value,
      ...browseLayout(terminalLayout, renderDetails, () => go('inventory'), current, other, scope),
      title: terminalLayout ? 'ADD FROM CATALOG' : 'Browse resources',
      getInstalledStatus: terminalLayout ? (item) => installedInScopes(item, current, other) : undefined,
      active,
      selected: selectedResource,
      onSelect: (_id, item) => select(item),
      onInstall: install,
    });
    return h(
      Box,
      { inventory: terminalLayout },
      result.value.errors.map((error) => h(Text, { key: error, role: 'alert' }, error)),
      terminalLayout ? list : h(Workspace, null, list, renderDetails(selectedResource)),
    );
  };
}

function sourceIdentity(resource) {
  return resource.sourceKey ?? resource.key ?? resource.offers?.[0]?.key;
}

function createInspection({ Inspection, Dialog, InspectionFrame = Dialog, Text, Busy = Text, Action }) {
  return function InspectionDialog({ actions, dialog, setDialog, close, installRevision }) {
    const { inspection, loading, resource, mode, ref } = dialog;
    if (loading)
      return h(
        InspectionFrame,
        { title: 'Source inspection', onClose: close },
        h(Busy, { role: 'status' }, 'Loading source…'),
      );
    if (dialog.error)
      return h(
        InspectionFrame,
        { title: 'Source inspection', onClose: close },
        h(Text, { role: 'alert' }, dialog.error.message),
      );
    const revision = (next) => openInspection(actions, { ...dialog, ref: next }, setDialog);
    const canInstall = ref && resource.kind !== 'plugin' && !resource.offers;
    return h(
      InspectionFrame,
      { title: 'Source inspection', onClose: close },
      h(Inspection, {
        ...inspection,
        revisions: dialog.revisions,
        title: mode === 'local' ? 'Installed preview / audit' : 'Source preview / audit',
        onBack: close,
        onRevisionSelect: revision,
      }),
      canInstall
        ? h(Action, { label: 'Install this revision', onActivate: () => installRevision(resource, ref) })
        : null,
    );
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

async function openRevisions(actions, resource, setDialog) {
  const settle = openPending(setDialog, { mode: 'revisions', resource });
  try {
    settle({ revisions: await actions.history({ id: sourceIdentity(resource) }) });
  } catch (error) {
    settle({ error });
  }
}

function browseHistory(useChooser, actions, resource, scope, setDialog) {
  if (useChooser && resource.kind !== 'plugin' && !resource.offers) return openRevisions(actions, resource, setDialog);
  return openInspection(actions, { mode: 'history', resource, scope }, setDialog);
}

function workspaceOperations({ actions, scope, setDialog, NativeInstall, Contribution, RevisionChooser }) {
  return {
    preview: (resource) => openInspection(actions, { mode: 'local', resource, scope }, setDialog),
    previewSource: (resource) => openInspection(actions, { mode: 'source', resource }, setDialog),
    history: (resource) => openInspection(actions, { mode: 'history', resource, scope }, setDialog),
    browseHistory: (resource) => browseHistory(Boolean(RevisionChooser), actions, resource, scope, setDialog),
    install: (resource, ref) => setDialog({ mode: 'options', resource, ref }),
    change: (operation, resource) =>
      beginReview(
        actions,
        operation,
        { id: operation === 'update' ? resource.sourceKey : resource.key, installedId: resource.key, scope },
        setDialog,
      ),
    bulk: (resources) =>
      beginReview(
        actions,
        'bulk',
        { resources: resources.map(({ key, sourceKey }) => ({ id: sourceKey, installedId: key })), scope },
        setDialog,
      ),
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

function createModal(primitives) {
  const InstallOptions = createInstallOptions(primitives);
  const Review = createReviewDialog(primitives);
  const Inspection = createInspection(primitives);
  return function WorkspaceModal({ dialog, actions, setDialog, refresh, roots, scope, operations }) {
    const close = () => closeWorkspaceDialog(actions, dialog, setDialog);
    switch (dialog.mode) {
      case 'options':
        return h(InstallOptions, {
          ...dialog,
          roots,
          initialScope: dialog.resource.sourceKey ? scope : 'user',
          onClose: close,
          onContinue: (payload) => beginReview(actions, 'install', payload, setDialog),
        });
      case 'review':
        return h(Review, {
          state: dialog,
          roots,
          onContinue: () => applyReview(actions, dialog, setDialog, refresh),
          onClose: close,
        });
      case 'revisions':
        return h(primitives.RevisionChooser, {
          ...dialog,
          onBack: close,
          onSelect: (ref) => operations.install(dialog.resource, ref),
        });
      case 'native':
      case 'contribution':
        return h(dialog.Component, { resource: dialog.resource, scope: dialog.scope, onBack: close });
      default:
        return h(Inspection, { actions, dialog, setDialog, close, installRevision: operations.install });
    }
  };
}

function versionDialog({ Dialog, Text, Action }, notice, dismiss, request) {
  return h(
    Dialog,
    { title: 'Kitia update available', onClose: dismiss, closeLabel: 'Later' },
    h(Text, null, `Kitia ${notice.latest} is available.`),
    notice.manager ? h(Action, { label: 'Update', onActivate: request }) : h(Text, null, notice.manualUpdate),
  );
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

function NoShortcuts() {
  return null;
}

function workspaceShortcuts(ShortcutPanel, page, terminalLayout) {
  return page === 'marketplace' && terminalLayout ? null : h(ShortcutPanel, { page });
}

function workspacePage(pages, page, props) {
  const Page = pages[page];
  return h(Page, props);
}

// A terminal reports an unreadable installation inventory once, in the inventory itself and for the chosen scope.
function pageErrors(terminalInventory, current, other, migrations) {
  if (!terminalInventory) return { current: current.error, migrations };
  const reported = current.error || other.error;
  return { migrations: reported ? { ...migrations, error: undefined } : migrations };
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
    ShortcutPanel = NoShortcuts,
    Guide = createGettingStartedGuide({ Section: Dialog, Text, Action }),
    terminalLayout = false,
  } = primitives;
  const pages = {
    inventory: createInstalledDashboardView(primitives),
    catalogs: createCatalogsPage(primitives),
    browse: createBrowsePage(primitives),
    marketplace: Marketplace,
  };
  const Modal = createModal(primitives);
  return function Dashboard({ actions, onExit, onUpdateRequested }) {
    const [page, go] = useState('inventory');
    const [marketplaceVisit, visitMarketplace] = useState(0);
    const [scope, switchScope] = useState('user');
    const [revision, advance] = useState(0);
    const [guide, setGuide] = useState(null);
    const [dialog, setDialog] = useState(null);
    const [maintenanceError, setMaintenanceError] = useState(null);
    const inventoryView = useState(initialInventoryView);
    const { current, other, session } = useDashboardReads(actions, scope, revision);
    const migrations = useDashboardResource(actions.migrations);
    const refresh = () => advance((value) => value + 1);
    const operations = workspaceOperations({
      actions,
      scope,
      setDialog,
      NativeInstall,
      Contribution,
      RevisionChooser: primitives.RevisionChooser,
    });
    const { notice, dismiss } = useVersionNotice(actions);
    useFirstRun(session.value, setGuide);
    const showingGuide = guide !== null;
    const visibleNotice = modalNotice(showingGuide, dialog, notice);
    const visiblePage = guidePage(terminalLayout, guide, page);
    const active = !(showingGuide || dialog || visibleNotice);
    const errors = pageErrors(terminalLayout && visiblePage === 'inventory', current, other, migrations);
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
      { overlay: !active, page: visiblePage },
      h(
        Enabled,
        { active },
        navigation(primitives, {
          version: session.value?.version,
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
      migrationNotice(Text, errors.migrations),
      [session.error, errors.current, maintenanceError]
        .filter(Boolean)
        .map((error) => h(Text, { key: error.message, role: 'alert' }, error.message)),
      h(
        Enabled,
        { active },
        workspacePage(pages, visiblePage, {
          key: marketplaceVisit,
          actions,
          operations,
          revision,
          refresh,
          current: current.value,
          other: other.value,
          error: current.error,
          otherError: other.error,
          view: inventoryView,
          loading: current.loading,
          active,
          go,
          scope,
          switchScope,
        }),
      ),
      workspaceShortcuts(ShortcutPanel, visiblePage, terminalLayout),
      h(
        Overlay,
        overlayProps(Overlay, primitives.Brand, showingGuide, dialog, session.value),
        showingGuide ? h(Guide, { step: guide, onStep: setGuide, onClose: () => setGuide(null) }) : null,
        visibleNotice ? versionDialog(primitives, notice, dismiss, requestUpdate) : null,
        dialog
          ? h(Modal, { dialog, actions, setDialog, refresh, roots: session.value?.roots ?? {}, scope, operations })
          : null,
      ),
    );
  };
}

function guidePage(terminalLayout, guide, page) {
  return terminalLayout && guide !== null ? ['inventory', 'browse', 'catalogs'][guide] : page;
}

function overlayProps(Overlay, Brand, guide, dialog, session) {
  return Overlay === Fragment ? null : { mode: guide ? 'guide' : dialog?.mode, version: session?.version, Brand };
}

function modalNotice(showingGuide, dialog, notice) {
  return !showingGuide && !dialog && notice;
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
