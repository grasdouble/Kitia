import { render, useInput, useWindowSize } from 'ink';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { CatalogPluginPreviewSelector, CatalogPluginRevision } from '../application/plugin-preview.js';
import type { WorkspaceSnapshot } from '../application/snapshot.js';
import { checkInstalledVersion, type VersionNotice } from '../application/version-check.js';
import type { InstallationScope } from '../core/installations/model.js';
import type { ScanError } from '../core/inventory/checks.js';
import {
  canPreviewInstalledResource,
  dashboardStatus,
  isSkillUpdateAvailable,
  filterInventory,
  inventoryCatalogLabels,
} from '../core/inventory/view.js';
import type { PluginInventory } from '../core/plugins/model.js';
import { catalogCandidateLabel, filterCatalogResources } from '../core/resources/catalog-view.js';
import type { CatalogResource } from '../core/resources/model.js';
import { groupCatalogPlugins, matchesCatalogPlugin, type CatalogPluginGroup } from '../presentation/catalog-plugins.js';
import { safeContributionTerminalText } from '../presentation/contribution-format.js';
import { matchesInstalledPlugin, nativePluginInventoryScope } from '../presentation/native-plugin-inventory.js';
import { DASHBOARD_THEME } from './colors.js';
import { dashboardControlsLayout } from './components/controls/control-layout-plan.mjs';
import type {
  DashboardControlButton,
  DashboardControlFilter,
  ControlsProps,
} from './components/controls/control-layout-plan.mjs';
import { resourceBrowserChromePlan } from './components/resource-browser.mjs';
import type { DashboardActions, DashboardSelfUpdate } from './contracts.js';
import { useDashboardActivity } from './features/activity.mjs';
import { useCatalogManagement } from './features/catalog-management/workflow.mjs';
import { useContribution } from './features/contribution.mjs';
import { useInspection } from './features/inspection/workflow.mjs';
import { inventoryMigrationModal, onboardingModal, versionAvailableModal } from './features/notices/modals.mjs';
import { useDashboardPluginActions } from './features/plugin-actions.mjs';
import { useResourceWorkflow } from './features/resources/workflow.mjs';
import {
  catalogFilterOptions,
  cycleCatalogFilter,
  cycleFilter,
  cycleIndex,
  cycleInventoryLicense,
  fitText,
  inventoryFilterOptions,
} from './helpers.mjs';
import {
  DashboardMouseRegions,
  dashboardSections,
  type DashboardControlFocus,
  type DashboardFilter,
  type DashboardMouseTarget,
  type DashboardSection,
} from './input-transport.mjs';
import { createDashboardInputTransport } from './input-transport.mjs';
import { ModalOverlay, loadingModal, modalFrame } from './modals.mjs';
import { createMarketplaceListing, PluginScreen } from './plugin-screen.mjs';
import { CatalogManagementScreen, CatalogScreen, InspectionScreen, InventoryScreen, ScreenFrame } from './screens.mjs';
import { DASHBOARD_HEADER_ROWS, DashboardHeader } from './sections/header.mjs';

const h = React.createElement;

type StartupOverlay = { status: 'loading' } | { status: 'failed'; message: string };
type DashboardData = WorkspaceSnapshot & { showOnboarding: boolean };
type DashboardLoader = (signal: AbortSignal) => Promise<DashboardData>;
type DashboardProps = {
  resources: CatalogResource[];
  errors?: ScanError[];
  actions?: DashboardActions;
  versionLabel?: string;
  onFinish: (success: boolean) => void;
  mouse?: DashboardMouseRegions;
  startup?: StartupOverlay;
};

export function Dashboard({
  resources,
  errors = [],
  actions = {},
  versionLabel: suppliedVersion,
  onFinish,
  mouse,
  startup,
}: DashboardProps) {
  const { columns = 80, rows = 24 } = useWindowSize();
  const installedVersion = process.env.KITIA_INSTALLED_VERSION || 'unknown';
  const versionLabel = suppliedVersion ?? installedVersion;
  const [versionNotice, setVersionNotice] = useState<VersionNotice | null>(null);
  const [selfUpdate, setSelfUpdate] = useState<DashboardSelfUpdate | null>();
  const [selfUpdateChoice, setSelfUpdateChoice] = useState(0);
  const prepareSelfUpdate = actions.prepareSelfUpdate;
  useEffect(() => {
    if (startup || installedVersion === 'unknown') return;
    let active = true;
    void checkInstalledVersion(installedVersion)
      .then(async (notice) => {
        if (!active || !notice) return;
        setVersionNotice(notice);
        if (prepareSelfUpdate) {
          const offer = await prepareSelfUpdate().catch(() => null);
          if (active) setSelfUpdate(offer);
        }
      })
      .catch(() => {
        // The local version remains visible when the registry is unavailable.
      });
    return () => {
      active = false;
    };
  }, [installedVersion, prepareSelfUpdate, startup]);
  type DashboardScreenMode = DashboardSection | 'plugins' | 'catalog' | 'catalog-management' | 'install-options';
  const [screenMode, setScreenMode] = useState<DashboardScreenMode>('inventory');
  const marketplaceMouse = useRef<((target: DashboardMouseTarget) => void) | null>(null);
  const [pluginPreviewError, setPluginPreviewError] = useState<string>();
  const [pluginRevisions, setPluginRevisions] = useState<{
    selector: CatalogPluginPreviewSelector;
    revisions: CatalogPluginRevision[];
    selectedIndex: number;
  } | null>(null);
  const [pluginInventory, setPluginInventory] = useState<PluginInventory | null>();
  const [pluginInventoryRevision, setPluginInventoryRevision] = useState(0);
  const [marketplaceInitialAdmin, setMarketplaceInitialAdmin] = useState(false);
  const marketplaceListing = useMemo(
    () => actions.plugins && createMarketplaceListing(actions.plugins),
    [actions.plugins],
  );
  const reloadPlugins = () => {
    marketplaceListing?.invalidate();
    setPluginInventoryRevision((revision) => revision + 1);
  };
  const [inventoryScope, setInventoryScope] = useState<InstallationScope>('user');
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState(false);
  const [showDetails, setShowDetails] = useState(true);
  const [tourStep, setTourStep] = useState<number | null>(actions.showOnboarding ? 0 : null);
  const tourStepRef = useRef<number | null>(actions.showOnboarding ? 0 : null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [controlFocus, setControlFocus] = useState<DashboardControlFocus>('list');
  const [controlActionIndex, setControlActionIndex] = useState(0);
  const [filterMenu, setFilterMenu] = useState<DashboardFilter | null>(null);
  const [filterMenuIndex, setFilterMenuIndex] = useState(0);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogFilterMode, setCatalogFilterMode] = useState(false);
  const [catalogIndex, setCatalogIndex] = useState(0);
  const [catalogManagementQuery, setCatalogManagementQuery] = useState('');
  const [catalogManagementFilterMode, setCatalogManagementFilterMode] = useState(false);
  const [catalogManagementSort, setCatalogManagementSort] = useState(0);
  const [inventorySort, setInventorySort] = useState(0);
  const [catalogSort, setCatalogSort] = useState(0);
  const [inventoryCatalogFilter, setInventoryCatalogFilter] = useState('all');
  const [inventoryKindFilter, setInventoryKindFilter] = useState('all');
  const [inventoryLicenseFilter, setInventoryLicenseFilter] = useState('all');
  const [showUnmanaged, setShowUnmanaged] = useState(true);
  const [catalogSourceFilter, setCatalogSourceFilter] = useState('all');
  const [catalogKindFilter, setCatalogKindFilter] = useState('all');
  const [catalogLicenseFilter, setCatalogLicenseFilter] = useState('all');
  const activity = useDashboardActivity();
  const { actionPending, actionMessage, setActionMessage, lastActionFailed } = activity;
  const [settledMessage, setSettledMessage] = useState(actionMessage);
  if (!actionPending && settledMessage !== actionMessage) setSettledMessage(actionMessage);
  const backgroundMessage = actionPending ? settledMessage : actionMessage;
  const inspector = useInspection(columns, rows);
  const { inspection } = inspector;
  const operations = useResourceWorkflow(actions, resources, errors, activity, setScreenMode, inspector.open, {
    columns,
    rows,
  });
  const catalogs = useCatalogManagement(actions, activity, operations.reloadInventory);
  const {
    catalogCandidates,
    userCatalogs,
    catalogFreshness,
    catalogManagementIndex,
    setCatalogManagementIndex,
    checkCatalogFreshness,
  } = catalogs;
  const compactContributionHeader = rows < 32 + DASHBOARD_HEADER_ROWS;
  const contributionHeaderRows = compactContributionHeader ? 1 : DASHBOARD_HEADER_ROWS;
  const contribution = useContribution(actions, columns, rows - contributionHeaderRows);
  const {
    installedResources,
    scanErrors,
    sourceVersionPicker,
    confirmation,
    actionFailure,
    openInstallOptions,
    openSourceVersions,
    runConfirmedAction,
    chooseConfirmation,
  } = operations;
  const [loadingFrame, setLoadingFrame] = useState(0);
  const inventoryLoading =
    startup?.status === 'loading'
      ? 'Loading inventory and catalogs...'
      : operations.inventoryRefreshing
        ? 'Refreshing inventory...'
        : operations.inventoryUpdatingSkills
          ? actionMessage || 'Updating eligible skills...'
          : undefined;
  const loaderMessage = contribution.loadingMessage || actionMessage || 'Loading...';
  const catalogManagementLoading = screenMode === 'catalog-management' && actionPending ? loaderMessage : undefined;
  const showLoader = Boolean(inventoryLoading || actionPending || contribution.loadingMessage);
  const checkingUpdate = Boolean(versionNotice && prepareSelfUpdate && selfUpdate === undefined);
  const checkingCatalogs = screenMode === 'catalog-management' && Object.values(catalogFreshness).includes('checking');
  const animateLoader = showLoader || checkingUpdate || checkingCatalogs;
  useEffect(() => {
    if (!animateLoader) return;
    const timer = setInterval(() => setLoadingFrame((frame) => frame + 1), 450);
    return () => clearInterval(timer);
  }, [animateLoader]);
  const migrationScopes = [
    ...new Set(
      scanErrors
        .filter((error) => error.code === 'INVENTORY_MIGRATION_REQUIRED')
        .map((error) => error.scope)
        .filter((scope) => ['project', 'user'].includes(scope)),
    ),
  ];

  const inventoryLabels = inventoryCatalogLabels(installedResources, userCatalogs);
  const scopedResources = useMemo(
    () => installedResources.filter(({ scope }) => scope === inventoryScope),
    [installedResources, inventoryScope],
  );
  const inventoryFilterResources = showUnmanaged
    ? scopedResources
    : scopedResources.filter((resource) => resource.managed !== false);
  const installedPlugins = pluginInventory?.plugins ?? [];
  const scopedPlugins = installedPlugins.filter((plugin) => nativePluginInventoryScope(plugin) === inventoryScope);
  const visibleResources = filterInventory(
    inventoryFilterResources,
    query,
    inventoryCatalogFilter,
    inventoryKindFilter,
    userCatalogs,
    inventoryLabels,
    inventoryLicenseFilter,
  );
  const unsortedInventory =
    screenMode === 'plugins'
      ? scopedPlugins.filter((plugin) => !query || matchesInstalledPlugin(plugin, query))
      : visibleResources;
  const inventorySortModes = ['Default', 'Name', 'Kind'] as const;
  function orderInventory(mode: number) {
    const order = inventorySortModes[mode];
    if (order === 'Default') return unsortedInventory;
    const kind = (resource: (typeof unsortedInventory)[number]) => ('kind' in resource ? resource.kind : 'plugin');
    return unsortedInventory
      .slice()
      .sort((a, b) => (order === 'Kind' ? kind(a).localeCompare(kind(b)) : 0) || a.id.localeCompare(b.id));
  }
  const visibleInventory = orderInventory(inventorySort);
  const activeInventoryIndex = Math.min(selectedIndex, Math.max(0, visibleInventory.length - 1));
  const inventorySelection = visibleInventory[activeInventoryIndex];
  const selectedInstalledPlugin = inventorySelection && 'client' in inventorySelection ? inventorySelection : undefined;
  const selectedResource = inventorySelection && 'kind' in inventorySelection ? inventorySelection : undefined;
  const refreshInventory = () => {
    if (actions.plugins) reloadPlugins();
    if (actions.refreshInventory) void operations.refreshInventory();
  };
  const candidates = catalogCandidates;
  const catalogPlugins = useMemo(
    () => (!startup && actions.plugins ? (actions.loadCatalogPlugins?.() ?? []) : []),
    [startup, actions.plugins, actions.loadCatalogPlugins, candidates, userCatalogs],
  );
  const catalogPluginGroups = useMemo(() => groupCatalogPlugins(catalogPlugins), [catalogPlugins]);
  useEffect(() => {
    if (startup || !actions.plugins) return;
    let active = true;
    void actions.plugins.inventory().then(
      (inventory) => {
        if (active) setPluginInventory(inventory);
      },
      () => {
        if (active) setPluginInventory(null);
      },
    );
    return () => {
      active = false;
    };
  }, [startup, actions.plugins, pluginInventoryRevision]);
  const catalogFilters = {
    catalog: catalogSourceFilter,
    kind: catalogKindFilter,
    license: catalogLicenseFilter,
  };
  const resetCatalogLicenseFilter = () => setCatalogLicenseFilter('all');
  const unsortedCatalog = [
    ...filterCatalogResources(candidates, catalogQuery, catalogSourceFilter, catalogKindFilter, userCatalogs, {
      license: catalogLicenseFilter === 'all' ? undefined : catalogLicenseFilter,
    }),
    ...((catalogKindFilter === 'all' || catalogKindFilter === 'plugin') && catalogLicenseFilter === 'all'
      ? catalogPluginGroups.filter(
          (group) =>
            (catalogSourceFilter === 'all' || catalogSourceFilter === group.catalog) &&
            matchesCatalogPlugin(group, catalogQuery),
        )
      : []),
  ];
  const catalogSortModes = ['Default', 'Name', 'Catalog'] as const;
  function orderCatalog(mode: number) {
    const order = catalogSortModes[mode];
    if (order === 'Default') return unsortedCatalog;
    const labels = order === 'Catalog' ? inventoryCatalogLabels(candidates, userCatalogs) : undefined;
    const catalogName = (resource: (typeof unsortedCatalog)[number], names: Map<CatalogResource, string>) =>
      resource.kind === 'plugin' ? resource.catalog : catalogCandidateLabel(resource, names);
    return unsortedCatalog
      .slice()
      .sort(
        (a, b) =>
          (labels ? catalogName(a, labels).localeCompare(catalogName(b, labels)) : 0) || a.id.localeCompare(b.id),
      );
  }
  const visibleCatalog = orderCatalog(catalogSort);
  const activeCatalogIndex = Math.min(catalogIndex, Math.max(0, visibleCatalog.length - 1));
  const catalogManagementSortModes = ['Default', 'Name', 'Status', 'Resources', 'Installed'] as const;
  const matchingManagedCatalogs = userCatalogs
    .map((catalog, index) => {
      const resources =
        catalogCandidates.reduce((total, resource) => total + Number(resource.catalog === catalog.name), 0) +
        catalogPluginGroups.reduce((total, group) => total + Number(group.catalog === catalog.name), 0);
      const installed = installedResources.filter(
        (resource) => resource.managed !== false && resource.catalog === catalog.name,
      ).length;
      return { catalog, index, resources, installed };
    })
    .filter(({ catalog }) =>
      `${catalog.name} ${catalog.repository}`.toLocaleLowerCase().includes(catalogManagementQuery.toLocaleLowerCase()),
    );
  const visibleManagedCatalogs = matchingManagedCatalogs.slice();
  const catalogManagementOrder = catalogManagementSortModes[catalogManagementSort];
  if (catalogManagementOrder !== 'Default') {
    visibleManagedCatalogs.sort((left, right) => {
      const order =
        catalogManagementOrder === 'Name'
          ? left.catalog.name.localeCompare(right.catalog.name)
          : catalogManagementOrder === 'Status'
            ? (catalogFreshness[left.catalog.name] || 'unknown').localeCompare(
                catalogFreshness[right.catalog.name] || 'unknown',
              )
            : catalogManagementOrder === 'Resources'
              ? right.resources - left.resources
              : right.installed - left.installed;
      return order || left.catalog.name.localeCompare(right.catalog.name);
    });
  }
  const activeManagedCatalogIndex = visibleManagedCatalogs.findIndex(({ index }) => index === catalogManagementIndex);
  const hasSelectedManagedCatalog = activeManagedCatalogIndex >= 0;
  const selectedManagedCatalogIndex = Math.max(0, activeManagedCatalogIndex);
  const controlSection =
    screenMode === 'catalog-management'
      ? 'catalogs'
      : screenMode === 'catalog' || screenMode === 'install-options'
        ? 'browse'
        : screenMode === 'plugins'
          ? 'plugins'
          : 'inventory';
  const catalogSelection = visibleCatalog[activeCatalogIndex];
  const selectedPlugin =
    catalogSelection?.kind === 'plugin' && 'targets' in catalogSelection ? catalogSelection : undefined;
  const selectedCandidate = catalogSelection?.kind === 'plugin' ? undefined : catalogSelection;
  const standaloneKinds = inventoryFilterOptions(
    inventoryFilterResources,
    'kind',
    inventoryCatalogFilter,
    inventoryKindFilter,
    inventoryLicenseFilter,
    userCatalogs,
  );
  const inventoryKinds = standaloneKinds;
  const inventoryControlsFilters: DashboardControlFilter[] = [
    { id: 'kind', value: inventoryKindFilter, options: inventoryKinds },
    {
      id: 'catalog',
      value: inventoryCatalogFilter,
      options: inventoryFilterOptions(
        inventoryFilterResources,
        'catalog',
        inventoryCatalogFilter,
        inventoryKindFilter,
        inventoryLicenseFilter,
        userCatalogs,
      ),
    },
    {
      id: 'license',
      value: inventoryLicenseFilter,
      options: inventoryFilterOptions(
        inventoryFilterResources,
        'license',
        inventoryCatalogFilter,
        inventoryKindFilter,
        inventoryLicenseFilter,
        userCatalogs,
      ),
    },
  ];
  const browseOptions = (filter: 'kind' | 'catalog' | 'license') => {
    const standard = catalogFilterOptions(candidates, filter, catalogFilters, userCatalogs);
    const extra =
      filter === 'kind'
        ? catalogPluginGroups.some(({ catalog }) => catalogSourceFilter === 'all' || catalog === catalogSourceFilter)
          ? ['plugin']
          : []
        : filter === 'catalog' && (catalogKindFilter === 'all' || catalogKindFilter === 'plugin')
          ? catalogPluginGroups.map(({ catalog }) => catalog)
          : [];
    return extra.length
      ? ['all', ...[...new Set([...standard.slice(1), ...extra])].sort((a, b) => a.localeCompare(b))]
      : standard;
  };
  const cycleBrowseFilter = (filter: 'kind' | 'catalog') => {
    const options = browseOptions(filter);
    return options[cycleIndex(options.length, options.indexOf(catalogFilters[filter]), 1)] ?? 'all';
  };
  const browseControlsFilters: DashboardControlFilter[] = [
    {
      id: 'kind',
      value: catalogKindFilter,
      options: browseOptions('kind'),
    },
    {
      id: 'catalog',
      value: catalogSourceFilter,
      options: browseOptions('catalog'),
    },
    {
      id: 'license',
      value: catalogLicenseFilter,
      options: catalogFilterOptions(candidates, 'license', catalogFilters, userCatalogs),
    },
  ];
  const canContribute =
    (selectedResource?.scope === 'project' || selectedResource?.scope === 'user') &&
    typeof actions.contributionOptions === 'function' &&
    typeof actions.contributionDestinations === 'function' &&
    typeof actions.reviewContribution === 'function' &&
    typeof actions.submitContribution === 'function';
  const skillUpdateCount = useMemo(
    () => scopedResources.reduce((count, resource) => count + Number(isSkillUpdateAvailable(resource)), 0),
    [scopedResources],
  );
  const inventoryActions: DashboardControlButton[] =
    controlSection === 'inventory'
      ? [
          ...(actions.refreshInventory ? [{ id: 'refresh-inventory', label: 'Refresh inventory' }] : []),
          ...(actions.updateSkills
            ? [{ id: 'update-all', label: `Update all (${skillUpdateCount})`, disabled: skillUpdateCount === 0 }]
            : []),
        ]
      : controlSection === 'plugins' && actions.plugins
        ? [{ id: 'refresh-inventory', label: 'Refresh inventory' }]
        : [];
  const catalogNavigationAction: DashboardControlButton =
    controlSection === 'catalogs' || controlSection === 'browse'
      ? { id: 'back-to-catalog', label: 'Back to Catalog' }
      : { id: 'manage-catalogs', label: 'Manage Catalog' };
  const topActions =
    controlSection === 'inventory'
      ? [...inventoryActions, { id: 'add-resource', label: 'Add' }, { id: 'manage-catalogs', label: 'Manage Catalog' }]
      : controlSection === 'plugins'
        ? actions.plugins
          ? [
              ...inventoryActions,
              { id: 'add-resource', label: 'Add' },
              { id: 'manage-marketplaces', label: 'Manage Marketplace' },
            ]
          : []
        : controlSection === 'browse'
          ? [catalogNavigationAction]
          : [];
  const hideInventoryRootActions = controlSection === 'inventory' && rows < 40 && Boolean(selectedResource);
  const topActionsUnderFilters = hideInventoryRootActions ? [] : topActions;
  const controlActions: DashboardControlButton[] =
    controlSection === 'inventory'
      ? [
          ...inventoryActions.filter(({ disabled }) => !disabled),
          ...(selectedResource &&
          selectedResource.managed !== false &&
          dashboardStatus(selectedResource) === 'update' &&
          actions.execute
            ? [{ id: 'update', label: 'Update resource' }]
            : []),
          ...(selectedResource && actions.execute
            ? [{ id: 'remove', label: selectedResource.managed === false ? 'Remove' : 'Uninstall' }]
            : []),
          ...(actions.execute && canPreviewInstalledResource(selectedResource)
            ? [{ id: 'preview', label: 'Preview / audit' }]
            : []),
          ...(canContribute
            ? [
                {
                  id: 'contribute',
                  label: selectedResource?.managed === false ? 'Contribute' : 'Propose local changes',
                },
              ]
            : []),
          ...(selectedResource?.managed !== false &&
          selectedResource?.source_repository &&
          selectedResource?.source_path &&
          actions.listSourceVersions &&
          actions.execute
            ? [{ id: 'revision', label: 'Revisions' }]
            : []),
        ]
      : controlSection === 'plugins'
        ? [
            ...inventoryActions.filter(({ disabled }) => !disabled),
            ...(selectedInstalledPlugin ? [{ id: 'manage-installed-plugin', label: 'Manage plugin' }] : []),
          ]
        : controlSection === 'browse'
          ? [
              catalogNavigationAction,
              ...(selectedPlugin && actions.previewPlugin ? [{ id: 'browse-plugin', label: 'Preview / audit' }] : []),
              ...(selectedPlugin?.sourcePath && actions.listCatalogPluginRevisions
                ? [{ id: 'plugin-revisions', label: 'Revisions' }]
                : []),
              ...(selectedPlugin?.targets.length && actions.plugins
                ? [{ id: 'install', label: 'Install plugin' }]
                : []),
              ...(selectedCandidate && actions.execute ? [{ id: 'install', label: 'Install resource' }] : []),
              ...(selectedCandidate && actions.execute ? [{ id: 'preview', label: 'Preview / audit' }] : []),
              ...(selectedCandidate?.source_repository &&
              selectedCandidate?.source_path &&
              actions.listSourceVersions &&
              actions.execute
                ? [{ id: 'revision', label: 'Revisions' }]
                : []),
            ]
          : [
              catalogNavigationAction,
              ...(actions.addCatalog
                ? [
                    { id: 'add-catalog', label: 'Add catalog' },
                    { id: 'presets', label: 'Presets' },
                  ]
                : []),
              ...(userCatalogs.length && actions.refreshCatalog
                ? [{ id: 'refresh-all-catalogs', label: 'Refresh all' }]
                : []),
              ...(actions.transferCatalogs
                ? [
                    { id: 'import-catalogs', label: 'Import' },
                    { id: 'export-catalogs', label: 'Export' },
                  ]
                : []),
              ...(hasSelectedManagedCatalog && actions.updateCatalog ? [{ id: 'edit-catalog', label: 'Edit' }] : []),
              ...(hasSelectedManagedCatalog && actions.refreshCatalog
                ? [{ id: 'refresh-catalog', label: 'Refresh' }]
                : []),
              ...(hasSelectedManagedCatalog && actions.removeCatalog
                ? [{ id: 'remove-catalog', label: 'Remove' }]
                : []),
            ];
  const scrollList = (direction: -1 | 1) => {
    const move = (length: number, setIndex: typeof setSelectedIndex) => {
      if (length) setIndex((current) => Math.max(0, Math.min(length - 1, Math.min(current, length - 1) + direction)));
    };
    if (controlSection === 'inventory' || controlSection === 'plugins') move(visibleInventory.length, setSelectedIndex);
    else if (controlSection === 'browse') move(visibleCatalog.length, setCatalogIndex);
    else if (controlSection === 'catalogs') {
      const next = cycleIndex(visibleManagedCatalogs.length, activeManagedCatalogIndex, direction);
      setCatalogManagementIndex(visibleManagedCatalogs[next]?.index ?? 0);
    }
  };
  const controlsBase: Omit<ControlsProps, 'modalActive'> = {
    columns,
    rows,
    section:
      controlSection === 'plugins'
        ? 'marketplace'
        : controlSection === 'inventory'
          ? 'inventory'
          : controlSection === 'browse'
            ? 'inventory'
            : 'inventory',
    sectionCounts: {
      inventory: installedResources.length,
    },
    showInventorySummary: controlSection === 'inventory',
    focus: controlFocus,
    query: controlSection === 'browse' ? catalogQuery : controlSection === 'catalogs' ? catalogManagementQuery : query,
    searchActive:
      controlSection === 'browse'
        ? catalogFilterMode
        : controlSection === 'catalogs'
          ? catalogManagementFilterMode
          : controlSection === 'inventory' || controlSection === 'plugins'
            ? filterMode
            : false,
    showSearch: true,
    sort:
      controlSection === 'inventory' || controlSection === 'plugins'
        ? inventorySortModes[inventorySort]
        : controlSection === 'browse'
          ? catalogSortModes[catalogSort]
          : controlSection === 'catalogs'
            ? catalogManagementSortModes[catalogManagementSort]
            : undefined,
    actionsInToolbar: !showDetails,
    ...(controlSection === 'inventory'
      ? {
          filters: inventoryControlsFilters,
          inventoryScope,
          showUnmanagedToggle: true,
          showUnmanaged,
        }
      : controlSection === 'plugins'
        ? { inventoryScope }
        : controlSection === 'browse'
          ? { filters: browseControlsFilters }
          : {}),
    menuFilter: filterMenu,
    menuOptions: filterMenu
      ? (controlSection === 'inventory' ? inventoryControlsFilters : browseControlsFilters).find(
          ({ id }) => id === filterMenu,
        )?.options || []
      : [],
    menuIndex: filterMenuIndex,
    actions: controlActions,
    ...(topActionsUnderFilters.length
      ? {
          actionsUnderFilters: topActionsUnderFilters,
          filterActionsCompact: rows < 50 || columns < 76,
        }
      : {}),
    actionIndex: controlActionIndex,
    mouse,
    scrollList,
  };

  const chromeRows =
    controlSection === 'catalogs'
      ? DASHBOARD_HEADER_ROWS + dashboardControlsLayout({ ...controlsBase, part: 'tabs' }).height
      : resourceBrowserChromePlan(
          {
            ...controlsBase,
            actions: topActions.length
              ? controlActions.filter(({ id }) => !topActions.some((action) => action.id === id))
              : controlActions,
            modalActive: true,
          },
          columns,
          rows,
        ).chromeRows;
  const pluginActions = useDashboardPluginActions(actions.plugins, activity, reloadPlugins, columns, rows, chromeRows);

  const openSection = (destination: DashboardSection | 'plugins' | 'catalog' | 'catalog-management') => {
    setFilterMenu(null);
    setFilterMode(false);
    setCatalogFilterMode(false);
    setControlFocus('list');
    setControlActionIndex(0);
    setScreenMode(destination);
    if (destination === 'catalog-management' && screenMode !== destination) void checkCatalogFreshness();
  };
  const openFilterMenu = (filter: DashboardFilter) => {
    const control = controlsBase.filters?.find(({ id }) => id === filter);
    if (!control) return;
    setFilterMenu(filter);
    setFilterMenuIndex(Math.max(0, control.options.indexOf(control.value)));
    setControlFocus(filter);
    setFilterMode(false);
    setCatalogFilterMode(false);
  };
  const chooseFilterValue = (filter: DashboardFilter, value: string) => {
    if (controlSection === 'inventory') {
      if (filter === 'catalog') setInventoryCatalogFilter(value);
      else if (filter === 'kind') setInventoryKindFilter(value);
      else setInventoryLicenseFilter(value);
      setSelectedIndex(0);
    } else if (filter === 'catalog') {
      setCatalogSourceFilter(value);
      resetCatalogLicenseFilter();
      setCatalogIndex(0);
    } else if (filter === 'kind') {
      setCatalogKindFilter(value);
      resetCatalogLicenseFilter();
      setCatalogIndex(0);
    } else {
      setCatalogLicenseFilter(value);
      setCatalogIndex(0);
    }
    setFilterMenu(null);
    setControlFocus(filter);
  };
  const pluginSelector = (group: CatalogPluginGroup): CatalogPluginPreviewSelector => ({
    catalog: group.catalog,
    id: group.id,
    ref: group.ref,
    sourcePath: group.sourcePath ?? '',
  });
  const openCatalogPluginRevisions = async (group: CatalogPluginGroup) => {
    if (!actions.listCatalogPluginRevisions || actionPending || !group.sourcePath) return;
    const selector = pluginSelector(group);
    activity.setActionPending(true);
    setActionMessage('Loading plugin revisions...');
    try {
      const revisions = await actions.listCatalogPluginRevisions(selector);
      if (revisions.length) setPluginRevisions({ selector, revisions, selectedIndex: 0 });
      else setPluginPreviewError('No verified plugin revisions were found.');
    } catch (error) {
      setPluginPreviewError(error instanceof Error ? error.message : String(error));
    } finally {
      activity.setActionPending(false);
      setActionMessage('');
    }
  };
  const openCatalogPlugin = async (selector: CatalogPluginPreviewSelector) => {
    if (!actions.previewPlugin || actionPending) return;
    activity.setActionPending(true);
    setActionMessage('Loading plugin source...');
    try {
      const result = await actions.previewPlugin(selector);
      inspector.openPlugin({ catalog: selector.catalog, kind: 'plugin', id: selector.id }, result);
    } catch (error) {
      setPluginPreviewError(error instanceof Error ? error.message : String(error));
    } finally {
      activity.setActionPending(false);
      setActionMessage('');
    }
  };
  const activateControlAction = (action: string) => {
    if (
      controlSection === 'catalogs' &&
      !hasSelectedManagedCatalog &&
      ['edit-catalog', 'refresh-catalog', 'remove-catalog'].includes(action)
    )
      return;
    if (action === 'toggle-unmanaged' && controlSection === 'inventory') {
      const wasEditingSearch = filterMode;
      setShowUnmanaged((value) => !value);
      setSelectedIndex(0);
      setFilterMode(false);
      setControlFocus(wasEditingSearch ? 'search' : 'unmanaged-toggle');
      return;
    }
    if (action === 'sort') {
      if (controlSection === 'inventory' || controlSection === 'plugins') {
        const next = cycleIndex(inventorySortModes.length, inventorySort, 1);
        setSelectedIndex(
          inventorySelection ? orderInventory(next).findIndex((item) => item === inventorySelection) : 0,
        );
        setInventorySort(next);
      } else if (controlSection === 'browse') {
        const next = cycleIndex(catalogSortModes.length, catalogSort, 1);
        setCatalogIndex(catalogSelection ? orderCatalog(next).indexOf(catalogSelection) : 0);
        setCatalogSort(next);
      } else if (controlSection === 'catalogs') {
        const next = cycleIndex(catalogManagementSortModes.length, catalogManagementSort, 1);
        setCatalogManagementSort(next);
      }
      setControlFocus('sort');
      setFilterMode(false);
      setCatalogFilterMode(false);
      setCatalogManagementFilterMode(false);
      setFilterMenu(null);
      return;
    }
    if (controlSection === 'plugins') {
      if (action === 'manage-installed-plugin' && selectedInstalledPlugin)
        pluginActions.openInstalled(selectedInstalledPlugin);
      else if (action === 'refresh-inventory') reloadPlugins();
      else if (action === 'add-resource') {
        setMarketplaceInitialAdmin(false);
        openSection('marketplace');
      } else if (action === 'manage-marketplaces') {
        setMarketplaceInitialAdmin(true);
        openSection('marketplace');
      }
      return;
    }
    if (controlSection === 'inventory') {
      if (action === 'add-resource') return openSection('catalog');
      if (action === 'manage-catalogs') return openSection('catalog-management');
      if (action === 'refresh-inventory') refreshInventory();
      else if (action === 'update-all') {
        if (skillUpdateCount) void operations.updateSkills(inventoryScope);
      } else if (action === 'preview' && selectedResource)
        void runConfirmedAction({ action: 'preview', resource: selectedResource });
      else if (action === 'revision' && selectedResource) void openSourceVersions(selectedResource, 'update');
      else if (
        action === 'update' &&
        selectedResource &&
        selectedResource.managed !== false &&
        dashboardStatus(selectedResource) === 'update'
      ) {
        operations.requestConfirmation({ action: 'update', resource: selectedResource }, 1);
      } else if (action === 'remove' && selectedResource) {
        operations.requestConfirmation({
          action: selectedResource.managed === false ? 'remove-unmanaged' : 'uninstall',
          resource: selectedResource,
        });
      } else if (action === 'contribute' && selectedResource && canContribute) void contribution.open(selectedResource);
      return;
    }
    if (controlSection === 'browse') {
      if (!controlActions.some(({ id, disabled }) => id === action && !disabled)) return;
      if (action === 'back-to-catalog') return openSection('inventory');
      if (selectedPlugin) {
        if (action === 'install') pluginActions.open(selectedPlugin);
        else if (action === 'browse-plugin') void openCatalogPlugin(pluginSelector(selectedPlugin));
        else if (action === 'plugin-revisions') void openCatalogPluginRevisions(selectedPlugin);
      } else if (selectedCandidate) {
        if (action === 'install') openInstallOptions(selectedCandidate);
        else if (action === 'preview') void runConfirmedAction({ action: 'preview', resource: selectedCandidate });
        else if (action === 'revision') void openSourceVersions(selectedCandidate, 'install');
      }
      return;
    }
    if (action === 'back-to-catalog') return openSection('inventory');
    catalogs.activateAction(action);
  };
  const chooseVersionUpdate = (index: number) => {
    if (index === 1 && selfUpdate) {
      selfUpdate.request();
      onFinish(true);
    } else {
      setVersionNotice(null);
    }
  };
  const choosePluginRevision = (index: number) => {
    const revision = pluginRevisions?.revisions[index];
    if (!pluginRevisions || !revision) return;
    setPluginRevisions(null);
    void openCatalogPlugin({ ...pluginRevisions.selector, revision: revision.sha });
  };
  const chooseInventoryScope = (scope: InstallationScope, focus: 'scope' | 'list') => {
    setControlFocus(focus);
    setFilterMode(false);
    setFilterMenu(null);
    if (scope === inventoryScope) return;
    setInventoryScope(scope);
    setQuery('');
    setInventoryKindFilter('all');
    setInventoryCatalogFilter('all');
    setInventoryLicenseFilter('all');
    setInventorySort(0);
    setSelectedIndex(0);
    setControlActionIndex(0);
    setActionMessage('');
  };
  const handleMouseTarget = (target: DashboardMouseTarget) => {
    if (startup || pluginPreviewError) return;
    if (screenMode === 'marketplace') return marketplaceMouse.current?.(target);
    if (pluginActions.active) return pluginActions.handleMouse(target);
    if (pluginRevisions) {
      if (target.type === 'modal-choice') choosePluginRevision(target.index);
      return;
    }
    if (contribution.active) {
      contribution.handleMouse(target);
      return;
    }
    if (inspection && target.type === 'preview-tree-file') return inspector.select(target.index);
    if (inspection && target.type === 'preview-pane') return inspector.focusPane(target.pane);
    if (target.type === 'catalog-modal-button' || target.type === 'catalog-modal-option') {
      catalogs.handleMouse(target);
      return;
    }
    if (target.type === 'modal-choice') {
      if (showVersionNotice && selfUpdate) chooseVersionUpdate(target.index);
      else if (confirmation) chooseConfirmation(target.index);
      return;
    }
    if (
      target.type === 'modal-option' ||
      target.type === 'modal-install-action' ||
      target.type === 'modal-install-scope' ||
      target.type === 'modal-select'
    ) {
      if (screenMode === 'install-options' && !confirmation && !actionPending) {
        if (target.type === 'modal-install-action') {
          if (target.action === 'review') operations.reviewOptions();
          else operations.cancelOptions();
        } else if (target.type === 'modal-install-scope') {
          operations.chooseScope(target.scope);
        } else if ('group' in target && target.group === 'destination') {
          if (target.type === 'modal-option') operations.chooseDestination(target.index);
          else operations.toggleDestinationMenu();
        } else if (target.type === 'modal-select' && target.action === 'dismiss') operations.closeInstallMenu();
      }
      return;
    }
    if (
      actionPending ||
      inspection ||
      actionFailure ||
      confirmation ||
      catalogs.active ||
      sourceVersionPicker ||
      showVersionNotice ||
      tourStep !== null ||
      migrationScopes.length ||
      screenMode === 'install-options'
    )
      return;
    if (target.type === 'section') openSection(target.section === 'marketplace' ? 'plugins' : target.section);
    else if (target.type === 'inventory-scope' && (controlSection === 'inventory' || controlSection === 'plugins'))
      chooseInventoryScope(target.scope, 'scope');
    else if (target.type === 'focus') {
      setControlFocus(target.focus);
      setFilterMenu(null);
      setFilterMode(target.focus === 'search' && controlSection === 'inventory');
      setCatalogFilterMode(target.focus === 'search' && controlSection === 'browse');
      setCatalogManagementFilterMode(target.focus === 'search' && controlSection === 'catalogs');
    } else if (target.type === 'filter-open') openFilterMenu(target.filter);
    else if (target.type === 'filter-option') chooseFilterValue(target.filter, target.value);
    else if (target.type === 'filter-dismiss') {
      setFilterMenu(null);
      setControlFocus(target.filter);
    } else if (target.type === 'row') {
      if (target.screen === 'inventory') setSelectedIndex(target.index);
      else if (target.screen === 'browse') setCatalogIndex(target.index);
      else if (target.screen === 'catalogs') setCatalogManagementIndex(target.index);
      setFilterMenu(null);
      setFilterMode(false);
      setCatalogFilterMode(false);
      setCatalogManagementFilterMode(false);
      setControlFocus('list');
    } else if (target.type === 'action') activateControlAction(target.action);
  };
  useLayoutEffect(() => {
    mouse?.setHandler(handleMouseTarget);
  });
  const controlFocusOrder: DashboardControlFocus[] = [
    'tabs',
    ...(controlSection === 'inventory' || controlSection === 'plugins' ? ['scope' as const] : []),
    ...(controlSection === 'inventory' ? ['unmanaged-toggle' as const] : []),
    ...(controlsBase.showSearch ? ['search' as const] : []),
    ...(controlsBase.filters || []).map(({ id }) => id),
    ...(controlsBase.sort ? ['sort' as const] : []),
    ...(controlActions.length ? ['actions' as const] : []),
    'list',
  ];
  const moveControlFocus = (backwards = false) => {
    const index = controlFocusOrder.indexOf(controlFocus);
    const offset = backwards ? -1 : 1;
    const next = controlFocusOrder[(index + offset + controlFocusOrder.length) % controlFocusOrder.length];
    setControlFocus(next);
    setFilterMenu(null);
    setFilterMode(next === 'search' && controlSection === 'inventory');
    setCatalogFilterMode(next === 'search' && controlSection === 'browse');
    setCatalogManagementFilterMode(next === 'search' && controlSection === 'catalogs');
    if (next === 'actions')
      setControlActionIndex((current) => Math.min(current, Math.max(0, controlActions.length - 1)));
  };

  useInput((input, key) => {
    const character = input.toLocaleLowerCase();
    if (screenMode === 'marketplace') return;
    if (
      (modal || contribution.active || inventoryLoading || catalogManagementLoading) &&
      key.shift &&
      (key.upArrow || key.downArrow)
    )
      return;
    if (pluginActions.active) {
      if (!actionPending && ((key.ctrl && character === 'c') || character === 'q')) onFinish(!lastActionFailed);
      else pluginActions.handleInput(input, key);
      return;
    }
    if (pluginPreviewError) {
      if (key.escape || key.return) setPluginPreviewError(undefined);
      return;
    }
    if (startup) {
      if (character === 'q' || (key.ctrl && character === 'c')) onFinish(startup.status === 'loading');
      return;
    }
    if (contribution.active) {
      contribution.handleInput(input, key);
      return;
    }
    if (actionPending) return;
    if (sourceVersionPicker) {
      operations.handleVersionInput(input, key);
      return;
    }
    if (pluginRevisions) {
      if (key.escape) setPluginRevisions(null);
      else if (key.upArrow || key.downArrow) {
        setPluginRevisions((current) =>
          current
            ? {
                ...current,
                selectedIndex: cycleIndex(current.revisions.length, current.selectedIndex, key.downArrow ? 1 : -1),
              }
            : null,
        );
      } else if (key.return || input === ' ') choosePluginRevision(pluginRevisions.selectedIndex);
      return;
    }
    if (inspection) {
      inspector.handleInput(input, key);
      return;
    }
    if (actionFailure) {
      operations.handleFailureInput(input, key);
      return;
    }
    if (migrationScopes.length) {
      if (key.return || key.escape || (key.ctrl && character === 'c')) onFinish(false);
      return;
    }
    if (showVersionNotice) {
      if (selfUpdate && (key.leftArrow || key.rightArrow)) setSelfUpdateChoice(key.rightArrow ? 1 : 0);
      else if (selfUpdate && character === 'u') chooseVersionUpdate(1);
      else if (key.return || input === ' ') chooseVersionUpdate(selfUpdateChoice);
      else if (key.escape) chooseVersionUpdate(0);
      return;
    }
    const activeTourStep = tourStepRef.current;
    if (activeTourStep !== null) {
      if (key.escape) {
        tourStepRef.current = null;
        setTourStep(null);
        setScreenMode('inventory');
      } else if (key.leftArrow) {
        const previous = Math.max(0, activeTourStep - 1);
        tourStepRef.current = previous;
        setTourStep(previous);
        setScreenMode(previous === 0 ? 'inventory' : previous === 1 ? 'catalog' : 'catalog-management');
      } else if (key.return || key.rightArrow || input === ' ') {
        if (activeTourStep === 2) {
          tourStepRef.current = null;
          setTourStep(null);
          setScreenMode('inventory');
        } else {
          const next = activeTourStep + 1;
          tourStepRef.current = next;
          setTourStep(next);
          setScreenMode(next === 1 ? 'catalog' : 'catalog-management');
        }
      }
      return;
    }
    if (character === '?' && !filterMode && !catalogFilterMode) {
      tourStepRef.current = 0;
      setTourStep(0);
      setScreenMode('inventory');
      return;
    }
    if (catalogs.active) {
      catalogs.handleInput(input, key);
      return;
    }
    if (screenMode === 'catalog-management' && !catalogManagementFilterMode) {
      const requiresCatalogSelection = key.delete || (!key.shift && ['e', 'r'].includes(character));
      if (requiresCatalogSelection && !hasSelectedManagedCatalog) return;
      if (catalogs.handleShortcut(input, key)) return;
    }

    if (confirmation) {
      operations.handleConfirmationInput(input, key);
      return;
    }
    if (screenMode === 'install-options') {
      if ((key.ctrl && character === 'c') || character === 'q') onFinish(!lastActionFailed);
      else operations.handleOptionsInput(input, key);
      return;
    }
    if (actionPending) return;
    if (filterMenu) {
      const options = controlsBase.filters?.find(({ id }) => id === filterMenu)?.options || [];
      if (key.tab || input === '\t') moveControlFocus(key.shift);
      else if (key.escape) setFilterMenu(null);
      else if ((key.upArrow || key.downArrow) && options.length) {
        setFilterMenuIndex(cycleIndex(options.length, filterMenuIndex, key.downArrow ? 1 : -1));
      } else if ((key.return || input === ' ') && options.length) {
        chooseFilterValue(filterMenu, options[Math.min(filterMenuIndex, options.length - 1)]);
      }
      return;
    }
    if (key.tab || input === '\t') {
      moveControlFocus(key.shift);
      return;
    }
    if (
      (controlSection === 'inventory' || controlSection === 'plugins') &&
      controlFocus === 'scope' &&
      (key.leftArrow || key.rightArrow)
    ) {
      chooseInventoryScope(key.leftArrow ? 'user' : 'project', 'scope');
      return;
    }
    if (controlFocus === 'tabs' && (key.leftArrow || key.rightArrow)) {
      const index = dashboardSections.indexOf(controlsBase.section);
      {
        const section = dashboardSections[cycleIndex(dashboardSections.length, index, key.rightArrow ? 1 : -1)];
        openSection(section === 'marketplace' ? 'plugins' : section);
      }
      return;
    }
    if (key.return || input === ' ') {
      if (controlFocus === 'unmanaged-toggle') return activateControlAction('toggle-unmanaged');
      if (controlFocus === 'sort') return activateControlAction('sort');
      const control = controlsBase.filters?.find(({ id }) => id === controlFocus);
      if (control) {
        openFilterMenu(control.id);
        return;
      }
    }
    if (controlFocus === 'actions' && controlActions.length) {
      if (key.leftArrow || key.rightArrow) {
        setControlActionIndex(cycleIndex(controlActions.length, controlActionIndex, key.rightArrow ? 1 : -1));
        return;
      }
      if (key.return || input === ' ') {
        const action = controlActions[controlActionIndex];
        if (action) activateControlAction(action.id);
        return;
      }
    }
    const activeFilter =
      screenMode === 'catalog'
        ? catalogFilterMode
        : screenMode === 'catalog-management'
          ? catalogManagementFilterMode
          : (screenMode === 'inventory' || screenMode === 'plugins') && filterMode;
    if ((key.ctrl && character === 'c') || (character === 'q' && !activeFilter)) {
      onFinish(!lastActionFailed);
      return;
    }

    if (!activeFilter) {
      if ((screenMode === 'inventory' || screenMode === 'plugins') && (character === '1' || character === '2'))
        return chooseInventoryScope(character === '1' ? 'user' : 'project', 'list');
      if (character === 'g' && screenMode === 'inventory') return openSection('catalog-management');
      if (character === 'a' && screenMode === 'inventory') return openSection('catalog');
      if (character === 'a' && screenMode === 'plugins' && actions.plugins) {
        setMarketplaceInitialAdmin(false);
        return openSection('marketplace');
      }
      if (character === 'g' && screenMode === 'plugins' && actions.plugins) {
        setMarketplaceInitialAdmin(true);
        return openSection('marketplace');
      }
      if (character === 'i' && screenMode !== 'inventory') return openSection('inventory');
      if (character === 'm') return openSection('plugins');
      if (key.escape && screenMode === 'catalog-management') return openSection('inventory');
    }

    if (screenMode === 'catalog-management' && catalogManagementFilterMode) {
      if (key.return) {
        setCatalogManagementFilterMode(false);
        setControlFocus('list');
      } else if (key.escape) {
        setCatalogManagementFilterMode(false);
        setCatalogManagementQuery('');
        setCatalogManagementIndex(0);
        setControlFocus('list');
      } else if (key.upArrow || key.downArrow) {
        const nextIndex = cycleIndex(visibleManagedCatalogs.length, activeManagedCatalogIndex, key.downArrow ? 1 : -1);
        setCatalogManagementIndex(visibleManagedCatalogs[nextIndex]?.index ?? 0);
      } else if (key.backspace || key.delete) {
        const nextQuery = Array.from(catalogManagementQuery).slice(0, -1).join('');
        setCatalogManagementQuery(nextQuery);
        setCatalogManagementIndex(
          Math.max(
            0,
            userCatalogs.findIndex(({ name, repository }) =>
              `${name} ${repository}`.toLocaleLowerCase().includes(nextQuery.toLocaleLowerCase()),
            ),
          ),
        );
      } else if (input && !key.ctrl && !key.meta && input >= ' ') {
        const nextQuery = catalogManagementQuery + input;
        setCatalogManagementQuery(nextQuery);
        setCatalogManagementIndex(
          Math.max(
            0,
            userCatalogs.findIndex(({ name, repository }) =>
              `${name} ${repository}`.toLocaleLowerCase().includes(nextQuery.toLocaleLowerCase()),
            ),
          ),
        );
      }
      return;
    }

    if (screenMode === 'catalog') {
      if (!catalogFilterMode && key.escape) return openSection('inventory');
      if (catalogFilterMode) {
        if (key.return) {
          setCatalogFilterMode(false);
          setControlFocus('list');
        } else if (key.escape) {
          setCatalogFilterMode(false);
          setCatalogQuery('');
          resetCatalogLicenseFilter();
          setCatalogIndex(0);
          setControlFocus('list');
        } else if (key.upArrow) setCatalogIndex(cycleIndex(visibleCatalog.length, activeCatalogIndex, -1));
        else if (key.downArrow) setCatalogIndex(cycleIndex(visibleCatalog.length, activeCatalogIndex, 1));
        else if (key.backspace || key.delete) {
          setCatalogQuery((value) => Array.from(value).slice(0, -1).join(''));
          setCatalogIndex(0);
        } else if (input && !key.ctrl && !key.meta && input >= ' ') {
          setCatalogQuery((value) => value + input);
          setCatalogIndex(0);
        }
      } else if (character === 'd') {
        setShowDetails((value) => !value);
      } else if (character === 'f') {
        setCatalogFilterMode(true);
        setControlFocus('search');
      } else if (character === 'c') {
        setCatalogSourceFilter(cycleBrowseFilter('catalog'));
        resetCatalogLicenseFilter();
        setCatalogIndex(0);
      } else if (character === 'k') {
        setCatalogKindFilter(cycleBrowseFilter('kind'));
        setCatalogLicenseFilter('all');
        setCatalogIndex(0);
      } else if (character === 'l') {
        setCatalogLicenseFilter(
          cycleCatalogFilter(catalogLicenseFilter, candidates, 'license', catalogFilters, userCatalogs),
        );
        setCatalogIndex(0);
      } else if (character === 'v') {
        activateControlAction(selectedPlugin ? 'plugin-revisions' : 'revision');
      } else if (character === 'p') {
        activateControlAction(selectedPlugin ? 'browse-plugin' : 'preview');
      } else if (key.upArrow) setCatalogIndex(cycleIndex(visibleCatalog.length, activeCatalogIndex, -1));
      else if (key.downArrow) setCatalogIndex(cycleIndex(visibleCatalog.length, activeCatalogIndex, 1));
      else if (key.return) activateControlAction('install');
      return;
    }

    if (screenMode === 'catalog-management') {
      if (character === 'd') setShowDetails((value) => !value);
      else if (character === 'f') {
        setCatalogManagementFilterMode(true);
        setControlFocus('search');
      } else if (key.upArrow || key.downArrow) {
        const nextIndex = cycleIndex(visibleManagedCatalogs.length, activeManagedCatalogIndex, key.downArrow ? 1 : -1);
        setCatalogManagementIndex(visibleManagedCatalogs[nextIndex]?.index ?? 0);
      }
      return;
    }

    if (filterMode) {
      if (key.return) {
        setFilterMode(false);
        setControlFocus('list');
      } else if (key.escape) {
        setFilterMode(false);
        setQuery('');
        setSelectedIndex(0);
        setControlFocus('list');
      } else if (key.upArrow) setSelectedIndex(cycleIndex(visibleInventory.length, activeInventoryIndex, -1));
      else if (key.downArrow) setSelectedIndex(cycleIndex(visibleInventory.length, activeInventoryIndex, 1));
      else if (key.backspace || key.delete) {
        setQuery((value) => Array.from(value).slice(0, -1).join(''));
        setSelectedIndex(0);
      } else if (input && !key.ctrl && !key.meta && input >= ' ') {
        setQuery((value) => value + input);
        setSelectedIndex(0);
      }
      return;
    }
    if (controlSection === 'plugins') {
      if (key.upArrow) setSelectedIndex(cycleIndex(visibleInventory.length, activeInventoryIndex, -1));
      else if (key.downArrow) setSelectedIndex(cycleIndex(visibleInventory.length, activeInventoryIndex, 1));
      else if (character === 'd') setShowDetails((value) => !value);
      else if (character === 'r') reloadPlugins();
      else if (character === 'f') {
        setFilterMode(true);
        setControlFocus('search');
      } else if (key.return && selectedInstalledPlugin) activateControlAction('manage-installed-plugin');
      return;
    }
    if (input === 'U' && controlSection === 'inventory' && actions.updateSkills) {
      activateControlAction('update-all');
    } else if (key.upArrow) setSelectedIndex(cycleIndex(visibleInventory.length, activeInventoryIndex, -1));
    else if (key.downArrow) setSelectedIndex(cycleIndex(visibleInventory.length, activeInventoryIndex, 1));
    else if (character === 'd') setShowDetails((value) => !value);
    else if (character === 'r') refreshInventory();
    else if (key.return && selectedInstalledPlugin) activateControlAction('manage-installed-plugin');
    else if (character === 'f') {
      setFilterMode(true);
      setControlFocus('search');
    } else if (character === 'c') {
      setInventoryCatalogFilter(
        cycleFilter(
          inventoryCatalogFilter,
          inventoryFilterResources,
          'catalog',
          'kind',
          inventoryKindFilter,
          userCatalogs,
        ),
      );
      setSelectedIndex(0);
    } else if (character === 'k') {
      setInventoryKindFilter(
        inventoryKinds[cycleIndex(inventoryKinds.length, inventoryKinds.indexOf(inventoryKindFilter), 1)],
      );
      setSelectedIndex(0);
    } else if (character === 'l') {
      setInventoryLicenseFilter(
        cycleInventoryLicense(
          inventoryLicenseFilter,
          inventoryFilterResources,
          inventoryCatalogFilter,
          inventoryKindFilter,
          userCatalogs,
        ),
      );
      setSelectedIndex(0);
    } else if (character === 'h') {
      activateControlAction('toggle-unmanaged');
    } else if (character === 'p' && canPreviewInstalledResource(selectedResource)) {
      void runConfirmedAction({ action: 'preview', resource: selectedResource });
    } else if (
      character === 'v' &&
      selectedResource &&
      selectedResource.managed !== false &&
      selectedResource.source_repository &&
      selectedResource.source_path &&
      typeof actions.listSourceVersions === 'function'
    ) {
      openSourceVersions(selectedResource, 'update');
    } else if (
      character === 'u' &&
      selectedResource &&
      selectedResource.managed !== false &&
      dashboardStatus(selectedResource) === 'update' &&
      typeof actions.execute === 'function'
    ) {
      operations.requestConfirmation({ action: 'update', resource: selectedResource }, 1);
    } else if ((key.delete || (key.backspace && !query)) && selectedResource && typeof actions.execute === 'function') {
      operations.requestConfirmation({
        action: selectedResource.managed === false ? 'remove-unmanaged' : 'uninstall',
        resource: selectedResource,
      });
    } else if (key.backspace && query) {
      setFilterMode(true);
      setQuery((value) => Array.from(value).slice(0, -1).join(''));
      setSelectedIndex(0);
    }
  });

  if (screenMode === 'marketplace') {
    return h(
      ScreenFrame,
      { columns, rows },
      h(PluginScreen, {
        manager: actions.plugins,
        listing: marketplaceListing,
        onInventory: setPluginInventory,
        loadCatalogMarketplaces: actions.loadCatalogMarketplaces,
        versionLabel,
        columns,
        rows,
        section: 'marketplace',
        initialAdmin: marketplaceInitialAdmin,
        sectionCounts: controlsBase.sectionCounts,
        mouse,
        mouseHandler: marketplaceMouse,
        onNavigate: (section) => openSection(section === 'marketplace' ? 'plugins' : section),
        onQuit: () => onFinish(!lastActionFailed),
      }),
    );
  }
  let baseScreen;
  const contributionConfirmation = contribution.confirmation();
  const contributionScreen =
    contribution.loadingMessage && contributionConfirmation ? contributionConfirmation : contribution.screen();
  let modal: ReturnType<typeof modalFrame> | null = null;
  if (migrationScopes.length) {
    modal = inventoryMigrationModal({ scopes: migrationScopes, columns });
  } else if (catalogs.active) {
    modal = catalogs.modal(columns);
  } else if (contribution.active) {
    modal = contributionConfirmation;
  } else if (pluginActions.active) {
    modal = pluginActions.modal();
  } else if (pluginRevisions) {
    const { revisions, selectedIndex } = pluginRevisions;
    const count = Math.max(1, Math.min(12, rows - 9, revisions.length));
    const first = Math.max(0, Math.min(selectedIndex - Math.floor(count / 2), revisions.length - count));
    modal = modalFrame(
      'PLUGIN REVISIONS',
      [
        ...revisions.slice(first, first + count).map((revision, offset) => {
          const index = first + offset;
          return {
            text: fitText(
              `${index === selectedIndex ? '›' : ' '} ${revision.date.slice(0, 10)}  ${revision.prefix}  ${revision.versions.join(', ') || 'No declared version'}  ${safeContributionTerminalText(revision.subject)}`,
              Math.max(20, Math.min(64, columns - 4)) - 4,
            ),
            mouseTarget: { type: 'modal-choice' as const, index },
            color: index === selectedIndex ? DASHBOARD_THEME.semantic.selected : undefined,
            bold: index === selectedIndex,
          };
        }),
        ...(revisions.length > count
          ? [`Showing ${first + 1}-${first + count} of ${revisions.length} revisions.`]
          : []),
        '↑↓ SELECT · ENTER PREVIEW / AUDIT · ESC BACK',
      ],
      columns,
      DASHBOARD_THEME.semantic.selected,
    );
  } else {
    modal = operations.modal(screenMode === 'install-options');
  }
  const showVersionNotice =
    Boolean(versionNotice) &&
    !modal &&
    !startup &&
    !showLoader &&
    !pluginPreviewError &&
    !inspection &&
    !contribution.active &&
    tourStep === null;
  if (startup?.status === 'failed') {
    modal = modalFrame(
      'COULD NOT LOAD WORKSPACE',
      [{ text: startup.message }, { text: 'Press Q or Ctrl+C to quit.' }],
      columns,
      DASHBOARD_THEME.semantic.accents.error,
    );
  } else if (showLoader) {
    modal =
      contribution.active && contributionConfirmation
        ? null
        : inventoryLoading || catalogManagementLoading
          ? null
          : loadingModal({ message: loaderMessage, frame: loadingFrame, columns });
  } else if (pluginPreviewError) {
    modal = modalFrame(
      'PLUGIN PREVIEW FAILED',
      [{ text: pluginPreviewError }, { text: 'Press Enter or Esc to close.' }],
      columns,
      DASHBOARD_THEME.semantic.accents.error,
    );
  } else if (showVersionNotice && versionNotice) {
    modal = versionAvailableModal(
      versionNotice.installed,
      versionNotice.available,
      versionNotice.changelogUrl,
      columns,
      prepareSelfUpdate ? selfUpdate : null,
      selfUpdateChoice,
      loadingFrame,
    );
  } else if (tourStep !== null && !actionFailure) {
    modal = onboardingModal(tourStep, columns);
  }
  const screenModalActive = Boolean(startup || modal || showLoader || screenMode === 'install-options');
  if (contributionScreen) {
    baseScreen = h(
      React.Fragment,
      null,
      h(DashboardHeader, { versionLabel, columns, compact: compactContributionHeader }),
      h(ModalOverlay, {
        modal: contributionScreen,
        columns,
        rows,
        mouse,
        interactive: !modal && !contribution.loadingMessage,
        backgroundRows: contributionHeaderRows,
        fullScreen: true,
      }),
    );
  } else if (inspection) {
    baseScreen = h(InspectionScreen, {
      ...inspection,
      versionLabel,
      columns,
      rows,
      mouse,
      scrollPane: inspector.scroll,
      scrollTree: inspector.scrollTree,
    });
  } else if (screenMode === 'catalog-management') {
    baseScreen = h(CatalogManagementScreen, {
      catalogs: visibleManagedCatalogs.map(({ catalog }) => catalog),
      catalogSourceIndexes: visibleManagedCatalogs.map(({ index }) => index),
      catalogResources: candidates,
      catalogPluginGroups,
      installedResources,
      selectedIndex: selectedManagedCatalogIndex,
      freshness: catalogFreshness,
      loadingMessage: catalogManagementLoading,
      loadingFrame,
      canAdd: typeof actions.addCatalog === 'function',
      canRemove: typeof actions.removeCatalog === 'function' && userCatalogs.length > 0,
      canEdit: typeof actions.updateCatalog === 'function' && userCatalogs.length > 0,
      canRefresh: typeof actions.refreshCatalog === 'function' && userCatalogs.length > 0,
      canTransfer: typeof actions.transferCatalogs === 'function',
      versionLabel,
      showDetails,
      columns,
      rows,
      controls: { ...controlsBase, modalActive: screenModalActive },
      modalActive: screenModalActive,
      tourStep,
    });
  } else if (screenMode === 'catalog' || screenMode === 'install-options') {
    baseScreen = h(CatalogScreen, {
      candidates,
      visible: visibleCatalog,
      pluginInventory,
      resources: installedResources,
      catalogs: userCatalogs,
      query: catalogQuery,
      filterMode: catalogFilterMode,
      catalogFilter: catalogSourceFilter,
      kindFilter: catalogKindFilter,
      licenseFilter: catalogLicenseFilter,
      selectedIndex: activeCatalogIndex,
      versionLabel,
      actionMessage: backgroundMessage,
      showDetails,
      columns,
      rows,
      controls: { ...controlsBase, modalActive: screenModalActive },
      modalActive: screenModalActive,
      tourStep,
    });
  } else {
    baseScreen = h(InventoryScreen, {
      resources: screenMode === 'plugins' ? [] : installedResources,
      pluginInventoryOnly: screenMode === 'plugins',
      visible: visibleInventory,
      pluginInventoryUnavailable: screenMode === 'plugins' && !actions.plugins,
      pluginInventoryIncomplete:
        screenMode === 'plugins' &&
        (pluginInventory === null ||
          pluginInventory?.clients.some(({ issues }) =>
            issues.some((message) => message.startsWith('Installed plugins unavailable:')),
          )),
      errors: scanErrors.filter(({ scope }) => scope === inventoryScope || scope === 'catalog'),
      refreshError: operations.inventoryRefreshError,
      actionNotice: operations.inventoryUpdateScope === inventoryScope ? operations.inventoryUpdateNotice : undefined,
      actionError: operations.inventoryUpdateScope === inventoryScope ? operations.inventoryUpdateError : undefined,
      loadingMessage: inventoryLoading,
      loadingFrame,
      query,
      filterMode,
      catalogFilter: inventoryCatalogFilter,
      kindFilter: inventoryKindFilter,
      licenseFilter: inventoryLicenseFilter,
      showUnmanaged,
      selectedIndex: activeInventoryIndex,
      versionLabel,
      actionMessage: backgroundMessage,
      showDetails,
      canExecute: typeof actions.execute === 'function' && Boolean(selectedResource),
      columns,
      rows,
      controls: { ...controlsBase, modalActive: screenModalActive },
      modalActive: screenModalActive,
      tourStep,
      inventoryLabels,
    });
  }
  const overlay =
    modal &&
    h(ModalOverlay, {
      modal,
      columns,
      rows,
      mouse,
      backgroundRows: contributionScreen ? contributionHeaderRows : inspection ? DASHBOARD_HEADER_ROWS : chromeRows,
    });
  return h(ScreenFrame, { columns, rows }, baseScreen, overlay);
}

function DashboardStartup({
  load,
  actions,
  ...props
}: Pick<DashboardProps, 'actions' | 'onFinish' | 'mouse' | 'versionLabel'> & { load: DashboardLoader }) {
  const [state, setState] = useState<StartupOverlay | { status: 'ready'; data: DashboardData }>({ status: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setState({ status: 'ready', data });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setState({ status: 'failed', message: error instanceof Error ? error.message : String(error) });
        }
      },
    );
    return () => controller.abort();
  }, [load]);

  if (state.status !== 'ready')
    return h(Dashboard, { ...props, actions, key: 'startup', resources: [], startup: state });
  const { inventory, catalog, showOnboarding } = state.data;
  return h(Dashboard, {
    ...props,
    key: 'ready',
    resources: inventory.resources,
    errors: inventory.errors,
    actions: { ...actions, catalogResources: catalog.resources, userCatalogs: catalog.catalogs, showOnboarding },
  });
}

export async function runDashboard(
  resources: CatalogResource[] | DashboardLoader,
  input: NodeJS.ReadStream,
  output: NodeJS.WriteStream,
  errors: ScanError[] = [],
  actions: DashboardActions = {},
  { versionLabel }: { versionLabel?: string } = {},
): Promise<boolean> {
  if (!input.isTTY || !output.isTTY || typeof input.setRawMode !== 'function') return false;

  return new Promise((resolve, reject) => {
    const transport = createDashboardInputTransport(input, output);
    let app: ReturnType<typeof render> | undefined;
    let finished = false;
    const onFinish = (success: boolean) => {
      if (finished) return;
      finished = true;
      input.removeListener('close', onInputClose);
      try {
        app?.unmount();
      } finally {
        transport.dispose();
        resolve(success);
      }
    };
    const onInputClose = () => onFinish(false);
    input.once('close', onInputClose);
    try {
      const props = { actions, onFinish, mouse: transport.mouse, versionLabel };
      const dashboard =
        typeof resources === 'function'
          ? h(DashboardStartup, { ...props, load: resources })
          : h(Dashboard, { ...props, resources, errors });
      app = render(dashboard, {
        stdin: transport.stdin,
        stdout: output,
        exitOnCtrlC: false,
        alternateScreen: true,
        interactive: true,
      });
      transport.enableMouse();
    } catch (error) {
      input.removeListener('close', onInputClose);
      finished = true;
      transport.dispose();
      reject(error);
      return;
    }
    app.waitUntilExit().catch((error) => {
      if (!finished) {
        input.removeListener('close', onInputClose);
        finished = true;
        try {
          app.unmount();
        } finally {
          transport.dispose();
          reject(error);
        }
      }
    });
  });
}
