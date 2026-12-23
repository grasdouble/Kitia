import { createElement as h, Fragment, useEffect, useMemo, useState } from 'react';

import { createGettingStartedGuide } from '../onboarding/index.js';
import { createInstalledDashboardView } from './inventory.js';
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

function createCatalogsPage({ Box, Text, Busy = Text, CatalogManager, Enabled }) {
  return function CatalogsPage({ actions, revision, refresh, active }) {
    const result = useDashboardResource(actions.catalogs, revision, { keepValue: true });
    const callbacks = useMemo(() => makeCatalogActions(actions, refresh), [actions, refresh]);
    const interactive = active && !result.loading;
    if (result.error) return h(Text, { role: 'alert' }, result.error.message);
    return h(
      Box,
      null,
      result.loading ? h(Busy, { role: 'status' }, 'Loading catalogs…') : null,
      result.value
        ? h(Enabled, { active: interactive }, h(CatalogManager, { ...result.value, ...callbacks, active: interactive }))
        : null,
    );
  };
}

function browseDetails({ Box, Heading, Text, Action, DetailsPane }, resource, operations) {
  if (!resource) return null;
  return h(
    DetailsPane ?? Box,
    DetailsPane ? { className: 'dashboard-resource-details', label: 'Details' } : null,
    h(Heading, null, 'Details'),
    h(Text, null, `${resource.name} · ${resource.kind ?? 'plugin'} · ${resource.catalog ?? ''}`),
    h(Text, null, resource.description ?? ''),
    h(Action, { label: 'Preview / audit', shortcut: 'p', onActivate: () => operations.previewSource(resource) }),
    h(Action, { label: 'Revisions', shortcut: 'v', onActivate: () => operations.history(resource) }),
  );
}

function firstBrowseResource(result, Workspace) {
  if (Workspace !== Fragment) return result.resources[0] ?? result.pluginGroups?.[0];
}

function createBrowsePage({ Box, Heading, Text, Busy = Text, Action, CatalogList, Workspace = Fragment, DetailsPane }) {
  const details = { Box, Heading, Text, Action, DetailsPane };
  return function BrowsePage({ actions, revision, operations, active }) {
    const result = useDashboardResource(actions.browse, revision);
    const [resource, select] = useState();
    if (result.loading) return h(Busy, { role: 'status' }, 'Loading catalog resources…');
    if (result.error) return h(Text, { role: 'alert' }, result.error.message);
    const selectedResource = resource ?? firstBrowseResource(result.value, Workspace);
    const install = (item) => (item.offers ? operations.nativeInstall(item) : operations.install(item));
    return h(
      Box,
      null,
      result.value.errors.map((error) => h(Text, { key: error, role: 'alert' }, error)),
      h(
        Workspace,
        null,
        h(CatalogList, {
          ...result.value,
          title: 'Browse resources',
          active,
          selected: selectedResource,
          onSelect: (_id, item) => select(item),
          onInstall: install,
        }),
        browseDetails(details, selectedResource, operations),
      ),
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

async function openInspection(actions, dialog, setDialog) {
  setDialog({ ...dialog, mode: dialog.mode, inspection: undefined, loading: true });
  try {
    const local = dialog.mode === 'local';
    const id = local ? dialog.resource.key : sourceIdentity(dialog.resource);
    const [inspection, revisions] = await Promise.all([
      local ? actions.localInspection({ id, scope: dialog.scope }) : actions.sourceInspection({ id, ref: dialog.ref }),
      dialog.mode === 'history' ? actions.history({ id }) : undefined,
    ]);
    setDialog((current) => (current ? { ...dialog, inspection, revisions, loading: false } : current));
  } catch (error) {
    setDialog((current) => (current ? { ...dialog, error, loading: false } : current));
  }
}

function workspaceOperations({ actions, scope, setDialog, NativeInstall, Contribution }) {
  return {
    preview: (resource) => openInspection(actions, { mode: 'local', resource, scope }, setDialog),
    previewSource: (resource) => openInspection(actions, { mode: 'source', resource }, setDialog),
    history: (resource) => openInspection(actions, { mode: 'history', resource, scope }, setDialog),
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
          onContinue: () => applyReview(actions, dialog, setDialog, refresh),
          onClose: close,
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

function navigation({ Box, Heading, Action, Brand, NavigationBar = Box }, version, page, go, openGuide, onExit) {
  const label = `Kitia${version ? ` ${version}` : ''}`;
  return h(
    Box,
    null,
    Brand ? h(Brand, { label }) : h(Heading, null, label),
    h(
      NavigationBar,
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
      onExit
        ? h(Action, { label: 'Quit', shortcut: page === 'inventory' ? 'q' : undefined, onActivate: onExit })
        : null,
    ),
  );
}

function NoShortcuts() {
  return null;
}

function workspacePage(pages, page, props) {
  const Page = pages[page];
  return h(Page, props);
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
  } = primitives;
  const pages = {
    inventory: createInstalledDashboardView(primitives),
    catalogs: createCatalogsPage(primitives),
    browse: createBrowsePage(primitives),
    marketplace: Marketplace,
  };
  const Guide = createGettingStartedGuide({ Section: Dialog, Text, Action });
  const Modal = createModal(primitives);
  return function Dashboard({ actions, onExit, onUpdateRequested }) {
    const [page, go] = useState('inventory');
    const [scope, switchScope] = useState('user');
    const [revision, advance] = useState(0);
    const [guide, setGuide] = useState(null);
    const [dialog, setDialog] = useState(null);
    const [maintenanceError, setMaintenanceError] = useState(null);
    const { current, other, session } = useDashboardReads(actions, scope, revision);
    const migrations = useDashboardResource(actions.migrations);
    const refresh = () => advance((value) => value + 1);
    const operations = workspaceOperations({ actions, scope, setDialog, NativeInstall, Contribution });
    const { notice, dismiss } = useVersionNotice(actions);
    useFirstRun(session.value, setGuide);
    const showingGuide = guide !== null;
    const visibleNotice = modalNotice(showingGuide, dialog, notice);
    const active = !(showingGuide || dialog || visibleNotice);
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
      { overlay: !active, page },
      h(
        Enabled,
        { active },
        navigation(primitives, session.value?.version, page, go, () => setGuide(0), onExit),
      ),
      migrationNotice(Text, migrations),
      [session.error, current.error, maintenanceError]
        .filter(Boolean)
        .map((error) => h(Text, { key: error.message, role: 'alert' }, error.message)),
      h(
        Enabled,
        { active },
        workspacePage(pages, page, {
          actions,
          operations,
          revision,
          refresh,
          current: current.value,
          other: other.value,
          loading: current.loading,
          active,
          go,
          scope,
          switchScope,
        }),
      ),
      h(ShortcutPanel, { page }),
      h(
        Overlay,
        Overlay === Fragment ? null : { mode: dialog?.mode, version: session.value?.version },
        showingGuide ? h(Guide, { step: guide, onStep: setGuide, onClose: () => setGuide(null) }) : null,
        visibleNotice ? versionDialog(primitives, notice, dismiss, requestUpdate) : null,
        dialog
          ? h(Modal, { dialog, actions, setDialog, refresh, roots: session.value?.roots ?? {}, scope, operations })
          : null,
      ),
    );
  };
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
