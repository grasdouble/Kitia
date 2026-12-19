import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

import type { InstallationTargets, InventorySnapshot, InventoryWorkspace } from '../../application/snapshot.js';
import type { InstallationScope } from '../../core/installations/model.js';
import { AnimatedMascot } from '../../presentation/animated-mascot.js';
import mascotUrl from '../../presentation/assets/kitia-mascot.svg?no-inline';
import type { SessionInfo } from '../maintenance-contract.js';
import { CatalogManagement } from './catalog-management.js';
import { BrowseCatalog } from './catalog.js';
import { Inventory, InventorySummary } from './inventory.js';
import { GettingStarted, guideSteps, MigrationNotice, VersionMaintenance } from './maintenance.js';
import { PageLoader } from './page-loader.js';
import { createMarketplaceRead, PluginManagement } from './plugins.js';
import { postSessionJson, readSessionJson } from './session-api.js';

import './style.css';

type SessionInventory = InventoryWorkspace & { targets: InstallationTargets };

const sections = {
  inventory: { label: 'Inventory', description: 'Review resources installed for this project or your user account.' },
  browse: {
    label: 'Browse resources',
    description: 'Discover skills, agents, instructions, and native plugins from your catalogs.',
  },
  catalogs: { label: 'Catalogs', description: 'Manage the sources that make resources available to Kitia.' },
  plugins: {
    label: 'Marketplaces',
    description: 'Manage native plugin marketplaces for Claude Code, GitHub Copilot CLI, and Oh My Pi.',
  },
} as const;

function App() {
  const [section, setSection] = useState<keyof typeof sections>('inventory');
  const [scope, setScope] = useState<InstallationScope>('user');
  const [showUnmanaged, setShowUnmanaged] = useState(false);
  const [data, setData] = useState<{
    snapshot: SessionInventory;
    token: string;
    info: SessionInfo;
    marketplaceRead: ReturnType<typeof createMarketplaceRead>;
  }>();
  const [guide, setGuide] = useState<number>();
  const [guideError, setGuideError] = useState<string>();
  const [savingGuide, setSavingGuide] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [error, setError] = useState<string>();
  const inventoryRead = useRef(0);
  const [inventoryRefresh, setInventoryRefresh] = useState<
    { status: 'pending' } | { status: 'failed'; message: string }
  >();

  useEffect(() => {
    const token = new URLSearchParams(location.hash.slice(1)).get('session');
    if (token) {
      sessionStorage.setItem('kitia-session', token);
      history.replaceState(null, '', location.pathname);
    }
    const session = token || sessionStorage.getItem('kitia-session');
    if (!session) {
      setError('Open the session URL printed by kitia web.');
      return;
    }
    const controller = new AbortController();
    void Promise.all([
      readSessionJson<SessionInventory>('/api/inventory', session, controller.signal),
      readSessionJson<SessionInfo>('/api/session', session, controller.signal),
    ]).then(
      ([snapshot, info]) => {
        if (controller.signal.aborted) return;
        setData({ snapshot, token: session, info, marketplaceRead: createMarketplaceRead(session) });
        if (info.showOnboarding) setGuide(0);
      },
      (failure: unknown) => {
        if (!controller.signal.aborted)
          setError(failure instanceof Error ? failure.message : 'Could not load the inventory.');
      },
    );
    return () => controller.abort();
  }, []);

  function applyInventory(inventory: InventorySnapshot) {
    inventoryRead.current++;
    setData((current) => current && { ...current, snapshot: { ...current.snapshot, inventory } });
  }

  async function reloadInventory() {
    if (!data) return;
    const read = ++inventoryRead.current;
    const snapshot = await readSessionJson<SessionInventory>('/api/inventory', data.token, AbortSignal.timeout(30_000));
    if (inventoryRead.current === read) setData((current) => current && { ...current, snapshot });
  }

  async function refreshInventory() {
    setInventoryRefresh({ status: 'pending' });
    try {
      await reloadInventory();
      setInventoryRefresh(undefined);
    } catch (failure) {
      const detail = failure instanceof Error ? failure.message : String(failure);
      setInventoryRefresh({ status: 'failed', message: `Could not refresh inventory: ${detail}` });
    }
  }

  function showStep(step: number) {
    setGuide(step);
    setSection(guideSteps[step].section);
  }

  async function closeGuide() {
    setGuide(undefined);
    if (!data?.info.showOnboarding || savingGuide) return;
    setGuideError(undefined);
    setSavingGuide(true);
    try {
      await postSessionJson('/api/onboarding/complete', data.token);
      setData((current) => current && { ...current, info: { ...current.info, showOnboarding: false } });
    } catch (failure) {
      setGuideError(
        failure instanceof Error
          ? `Could not save guide completion: ${failure.message}`
          : 'Could not save guide completion.',
      );
    } finally {
      setSavingGuide(false);
    }
  }

  if (stopped)
    return (
      <main className="page-content">
        <h1>Kitia web session closed</h1>
        <p>
          Kitia starts a new web session if the update succeeds. Check the launch terminal for the result and the new
          private URL.
        </p>
      </main>
    );

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Workspace navigation">
        <div className="brand">
          <AnimatedMascot src={mascotUrl} />
          <strong>Kitia</strong>
        </div>
        <nav className="app-sections" aria-label="Kitia sections">
          {(Object.keys(sections) as (keyof typeof sections)[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-current={section === key ? 'page' : undefined}
              onClick={() => setSection(key)}
            >
              {sections[key].label}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          {data ? (
            <button type="button" onClick={() => showStep(0)}>
              Getting started
            </button>
          ) : null}
          {data && data.info.version !== 'unknown' ? <small>Kitia {data.info.version}</small> : null}
        </div>
      </aside>
      <main className="page-content" id="workspace-content">
        <header className="page-heading">
          <h1>{sections[section].label}</h1>
          <p>{sections[section].description}</p>
        </header>
        {data ? (
          <>
            {savingGuide ? <PageLoader label="Saving guide completion…" variant="inline" /> : null}
            {guideError ? <p role="alert">{guideError}</p> : null}
            <VersionMaintenance token={data.token} onStopped={() => setStopped(true)} />
            <MigrationNotice inventory={data.snapshot.inventory} targets={data.snapshot.targets} />
          </>
        ) : null}
        {error ? (
          <p role="alert">{error}</p>
        ) : !data ? (
          <PageLoader label="Loading inventory…" />
        ) : section === 'plugins' ? (
          <PluginManagement token={data.token} listing={data.marketplaceRead} />
        ) : section === 'catalogs' ? (
          <CatalogManagement
            token={data.token}
            onChanged={() => {
              data.marketplaceRead.invalidate();
              return reloadInventory();
            }}
          />
        ) : section === 'browse' ? (
          <BrowseCatalog
            inventory={data.snapshot.inventory}
            targets={data.snapshot.targets}
            token={data.token}
            onInstalled={applyInventory}
            onPluginsChanged={data.marketplaceRead.invalidate}
          />
        ) : (
          <>
            <InventorySummary inventory={data.snapshot.inventory} />
            <nav className="scope-switch" aria-label="Inventory scope">
              <button type="button" aria-pressed={scope === 'user'} onClick={() => setScope('user')}>
                User
              </button>
              <button type="button" aria-pressed={scope === 'project'} onClick={() => setScope('project')}>
                Project
              </button>
            </nav>
            {inventoryRefresh?.status === 'pending' ? (
              <PageLoader label="Refreshing inventory…" variant="inline" />
            ) : null}
            {inventoryRefresh?.status === 'failed' ? <p role="alert">{inventoryRefresh.message}</p> : null}
            <Inventory
              key={scope}
              data={data.snapshot}
              scope={scope}
              target={data.snapshot.targets[scope]}
              token={data.token}
              showUnmanaged={showUnmanaged}
              onShowUnmanagedChange={setShowUnmanaged}
              onChanged={applyInventory}
              onPluginsChanged={data.marketplaceRead.invalidate}
              onRefresh={refreshInventory}
              refreshing={inventoryRefresh?.status === 'pending'}
            />
          </>
        )}
        {guide !== undefined ? (
          <GettingStarted step={guide} onStep={showStep} onClose={() => void closeGuide()} />
        ) : null}
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
