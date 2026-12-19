import type { Key } from 'ink';
import { useState } from 'react';

import {
  availableInstallationDestinations,
  installationPath,
  installationScopes,
  resolveInstallationDestinations,
  type InstallationDestination,
} from '../../../core/installations/destinations.js';
import type { InstallationScope } from '../../../core/installations/model.js';
import type { ScanError } from '../../../core/inventory/checks.js';
import type { CatalogResource } from '../../../core/resources/model.js';
import type { DashboardActionResult } from '../../action-result.js';
import { createForceRetryPrompt } from '../../action-retry.mjs';
import type { DashboardActions, SourceVersionOption } from '../../contracts.js';
import { cycleIndex } from '../../helpers.mjs';
import { yieldToRenderer, type DashboardActivity } from '../activity.mjs';
import { optionsModal, confirmationModal, actionFailureModal, sourceVersionsModal } from './modals.mjs';
import type { PendingDashboardAction } from './types.js';

export function useResourceWorkflow(
  actions: DashboardActions,
  resources: CatalogResource[],
  errors: ScanError[],
  activity: DashboardActivity,
  navigate: (screen: 'catalog' | 'install-options') => void,
  inspect: (resource: CatalogResource, result: DashboardActionResult) => void,
  { columns, rows }: { columns: number; rows: number },
) {
  const { actionPending, setActionPending, setActionMessage, setLastActionFailed } = activity;
  const setScreenMode = navigate;
  const [installedResources, setInstalledResources] = useState(() => [...resources]);
  const [scanErrors, setScanErrors] = useState(() => [...errors]);
  const [inventoryRefreshError, setInventoryRefreshError] = useState<string>();
  const [inventoryUpdatingSkills, setInventoryUpdatingSkills] = useState(false);
  const [inventoryUpdateNotice, setInventoryUpdateNotice] = useState<string>();
  const [inventoryUpdateError, setInventoryUpdateError] = useState<string>();
  const [inventoryUpdateScope, setInventoryUpdateScope] = useState<InstallationScope>();
  const updateSkills = async (scope: InstallationScope) => {
    if (!actions.updateSkills || actionPending) return;
    setActionPending(true);
    setInventoryUpdatingSkills(true);
    setInventoryUpdateScope(scope);
    setLastActionFailed(false);
    setInventoryUpdateNotice(undefined);
    setInventoryUpdateError(undefined);
    setActionMessage('Updating eligible skills...');
    await yieldToRenderer();
    try {
      const result = await actions.updateSkills(scope, (message) => setActionMessage(message));
      setInstalledResources([...result.resources]);
      setScanErrors([...result.errors]);
      setInventoryUpdateNotice(result.messages.filter(Boolean).join('\\n') || undefined);
      setInventoryUpdateError(
        result.failures.map(({ scope, message }) => `${scope}: ${message}`).join('\\n') || undefined,
      );
      setLastActionFailed(result.failures.length > 0);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setInventoryUpdateError(`Could not update skills: ${detail}`);
      setLastActionFailed(true);
    } finally {
      setInventoryUpdatingSkills(false);
      setActionPending(false);
      setActionMessage('');
    }
  };

  const [inventoryRefreshing, setInventoryRefreshing] = useState(false);
  const [installResource, setInstallResource] = useState<CatalogResource | null>(null);
  const [installScope, setInstallScope] = useState<InstallationScope>('user');
  const [destinationSelections, setDestinationSelections] = useState<
    Partial<Record<InstallationScope, readonly InstallationDestination[]>>
  >({});
  const [installFocus, setInstallFocus] = useState<'scope' | 'destinations' | 'review' | 'cancel'>('scope');
  const [installMenu, setInstallMenu] = useState<number | null>(null);
  const [confirmation, setConfirmation] = useState<PendingDashboardAction | null>(null);
  const [confirmationChoice, setConfirmationChoice] = useState(0);
  const [confirmationStage, setConfirmationStage] = useState(1);
  const [actionFailure, setActionFailure] = useState<{
    action: string;
    message: string;
    auditLines?: readonly string[];
  } | null>(null);
  const [failurePage, setFailurePage] = useState(0);
  const [sourceVersionPicker, setSourceVersionPicker] = useState<{
    resource: CatalogResource;
    versions: SourceVersionOption[];
    selectedIndex: number;
    action: 'install' | 'update';
  } | null>(null);
  const [installRef, setInstallRef] = useState<string | null>(null);

  const scopeChoices = installResource
    ? installationScopes.filter((scope) => availableInstallationDestinations(installResource.kind, scope).length)
    : [];
  const findInstallation = (candidate: CatalogResource, scope: InstallationScope) =>
    installedResources.find(
      (resource) =>
        resource.managed !== false &&
        resource.scope === scope &&
        resource.catalog === candidate.catalog &&
        resource.kind === candidate.kind &&
        resource.id === candidate.id,
    );
  const installed = installResource ? findInstallation(installResource, installScope) : undefined;
  const replacing = Boolean(installed && installRef);
  const scopeError = scanErrors.find((error) => error.scope === installScope);
  const selection = installResource
    ? (destinationSelections[installScope] ??
      resolveInstallationDestinations(installResource.kind, installScope).map(({ id }) => id))
    : [];
  const destinationChoices =
    installResource && !replacing
      ? availableInstallationDestinations(installResource.kind, installScope).map((layout) => {
          const path = installationPath(layout, installResource.id);
          const tracked = installed?.paths?.includes(path) ?? false;
          return {
            id: layout.id,
            label: layout.label,
            directory: layout.directory,
            tracked,
            selected: !tracked && selection.includes(layout.id),
          };
        })
      : [];
  const selectedDestinations = destinationChoices.filter(({ selected }) => selected).map(({ id }) => id);
  const canReview = !scopeError && (replacing || selectedDestinations.length > 0);

  const queueForceRetry = (
    requested: PendingDashboardAction,
    failure: {
      code?: string;
      category?: string;
      paths?: string[];
      recoverable?: boolean;
      userMessage?: string;
      agent?: string;
    },
  ): boolean => {
    const prompt = createForceRetryPrompt(requested, failure);
    if (!prompt) return false;
    setConfirmation(prompt.confirmation);
    setConfirmationChoice(0);
    setActionMessage(prompt.message);
    return true;
  };

  const openSourceVersions = async (resource: CatalogResource, action: 'install' | 'update' = 'install') => {
    if (!actions.listSourceVersions || actionPending) return;
    setActionPending(true);
    setActionMessage(`Loading commit history for ${resource.id}...`);
    setActionFailure(null);
    try {
      await yieldToRenderer();
      const versions = await actions.listSourceVersions(resource);
      if (!versions.length) {
        setActionFailure({
          action: 'versions',
          message: `No commits found for ${resource.catalog}:${resource.kind}:${resource.id}.`,
        });
        return;
      }
      setSourceVersionPicker({ resource, versions, selectedIndex: 0, action });
    } catch (error) {
      setActionFailure({
        action: 'versions',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setActionPending(false);
      setActionMessage('');
    }
  };
  const reloadInventory = async () => {
    if (!actions.refreshInventory) return;
    const { resources, errors } = await actions.refreshInventory();
    setInstalledResources(resources);
    setScanErrors(errors);
  };

  const refreshInventory = async () => {
    if (!actions.refreshInventory || actionPending) return;
    setActionPending(true);
    setInventoryRefreshing(true);
    setActionMessage('');
    setInventoryRefreshError(undefined);
    try {
      await yieldToRenderer();
      await reloadInventory();
      setLastActionFailed(false);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setInventoryRefreshError(`Could not refresh inventory: ${detail}`);
      setLastActionFailed(true);
    } finally {
      setInventoryRefreshing(false);
      setActionPending(false);
    }
  };

  const runConfirmedAction = async (requested: PendingDashboardAction) => {
    setActionPending(true);
    setLastActionFailed(false);
    setActionFailure(null);
    setFailurePage(0);
    const inspectionAction = requested.action === 'preview';
    const progressLabel =
      requested.action === 'install'
        ? 'Installing'
        : requested.action === 'update'
          ? 'Updating'
          : requested.action === 'remove-unmanaged'
            ? 'Removing'
            : requested.action === 'uninstall'
              ? 'Uninstalling'
              : 'Previewing';
    const completedLabel =
      requested.action === 'install'
        ? 'Installed'
        : requested.action === 'update'
          ? 'Updated'
          : requested.action === 'remove-unmanaged'
            ? 'Removed'
            : requested.action === 'uninstall'
              ? 'Uninstalled'
              : 'Previewed';
    setActionMessage(`${progressLabel} ${requested.resource.kind}:${requested.resource.id}...`);
    await yieldToRenderer();
    try {
      if (!actions.execute) throw new Error('Dashboard action handler is unavailable.');
      const result = await actions.execute(requested.action, requested.resource, {
        scope: requested.scope,
        destinations: requested.destinations,
        ...(requested.ref ? { ref: requested.ref } : {}),
        ...(requested.forceRetry && !requested.ghForceRetry ? { force: true } : {}),
        ...(requested.ghForceRetry ? { ghForce: true, ghForceAgent: requested.ghForceAgent } : {}),
        onProgress: (message) => setActionMessage(message),
      });
      if (Array.isArray(result.resources)) setInstalledResources([...result.resources]);
      if (Array.isArray(result.errors)) setScanErrors([...result.errors]);
      const outcome = result.messages?.filter(Boolean).join('\n');
      const failed = result.code !== 0;
      setLastActionFailed(failed);
      if (failed) {
        const failure = result.failure;
        if (!failure || !queueForceRetry(requested, failure)) {
          const errorText =
            failure?.userMessage ||
            (requested.action === 'update'
              ? `Update failed (exit ${result.code}); no safe cause details were provided by the action handler.`
              : `Action failed (exit ${result.code}).`);
          setActionFailure({
            action: requested.action,
            message: errorText,
            auditLines: failure?.auditLines,
          });
          setActionMessage(`Action failed${result.code ? ` (exit ${result.code})` : ''}: ${errorText}`);
        }
      } else if (inspectionAction) {
        inspect(requested.resource, result);
        setActionMessage('');
      } else {
        setActionMessage(outcome || `${completedLabel} ${requested.resource.kind}:${requested.resource.id}.`);
      }
    } catch (error) {
      const typed = error as Error & {
        code?: string;
        category?: string;
        paths?: string[];
        recoverable?: boolean;
        userMessage?: string;
        agent?: string;
      };
      setLastActionFailed(true);
      if (!queueForceRetry(requested, typed)) {
        const message = typed.userMessage || (error instanceof Error ? error.message : String(error));
        setActionFailure({ action: requested.action, message });
        setActionMessage(`Action failed: ${message}`);
      }
    } finally {
      setActionPending(false);
    }
  };

  const openInstallOptions = (resource: CatalogResource, ref: string | null = null) => {
    setInstallResource(resource);
    setInstallRef(ref);
    const userSupported = availableInstallationDestinations(resource.kind, 'user').length > 0;
    setInstallScope(userSupported ? 'user' : 'project');
    setDestinationSelections({});
    const replacingProject = !userSupported && ref && findInstallation(resource, 'project');
    setInstallFocus(
      userSupported
        ? 'scope'
        : replacingProject
          ? scanErrors.some(({ scope }) => scope === 'project')
            ? 'cancel'
            : 'review'
          : 'destinations',
    );
    setInstallMenu(null);
    setScreenMode('install-options');
  };
  const chooseConfirmation = (choice: number) => {
    if (!confirmation) return;
    if (choice === 0) {
      if (confirmation.action === 'install') setScreenMode('install-options');
      setConfirmation(null);
      setConfirmationStage(1);
      setConfirmationChoice(0);
      return;
    }
    if (actionPending) return;
    if (confirmation.action === 'remove-unmanaged' && confirmationStage === 1) {
      setConfirmationStage(2);
      setConfirmationChoice(0);
      return;
    }
    const requested = confirmation;
    setConfirmation(null);
    setConfirmationStage(1);
    setConfirmationChoice(0);
    const fromInstallOptions = requested.action === 'install' || (requested.action === 'update' && requested.scope);
    if (fromInstallOptions) cancelOptions();
    void runConfirmedAction(requested);
  };

  const requestConfirmation = (requested: PendingDashboardAction, choice = 0) => {
    setConfirmation(requested);
    setConfirmationChoice(choice);
    setConfirmationStage(1);
    setActionMessage('');
  };
  const handleVersionInput = (input: string, key: Key) => {
    if (!sourceVersionPicker) return;
    if (key.escape) setSourceVersionPicker(null);
    else if (key.upArrow || key.downArrow) {
      setSourceVersionPicker((current) =>
        current
          ? {
              ...current,
              selectedIndex: cycleIndex(current.versions.length, current.selectedIndex, key.upArrow ? -1 : 1),
            }
          : current,
      );
    } else if (key.return) {
      const { resource, versions, selectedIndex, action } = sourceVersionPicker;
      const ref = versions[selectedIndex].sha;
      setSourceVersionPicker(null);
      if (action === 'update') {
        requestConfirmation({ action, resource, ref }, 1);
      } else {
        openInstallOptions(resource, ref);
      }
    }
  };
  const handleConfirmationInput = (input: string, key: Key) => {
    const character = input.toLocaleLowerCase();
    if ((key.ctrl && character === 'c') || key.escape || character === 'n') chooseConfirmation(0);
    else if (key.leftArrow || key.rightArrow || key.upArrow || key.downArrow) {
      setConfirmationChoice(confirmationChoice === 0 ? 1 : 0);
    } else if (character === 'y') chooseConfirmation(1);
    else if (key.return) chooseConfirmation(confirmationChoice);
  };
  const reviewOptions = () => {
    if (!installResource || !canReview || installMenu !== null) return;
    setInstallFocus('review');
    if (installed && installRef) {
      requestConfirmation({ action: 'update', resource: installed, scope: installScope, ref: installRef }, 1);
    } else {
      requestConfirmation({
        action: 'install',
        resource: { ...installResource, scope: installScope },
        scope: installScope,
        destinations: selectedDestinations,
        ...(installRef ? { ref: installRef } : {}),
      });
    }
  };
  const cancelOptions = () => {
    setScreenMode('catalog');
    setInstallResource(null);
  };
  const chooseScope = (scope: InstallationScope) => {
    if (scopeChoices.length < 2 || !scopeChoices.includes(scope)) return;
    setInstallScope(scope);
    setInstallFocus('scope');
    setInstallMenu(null);
  };
  const chooseDestination = (index: number) => {
    if (installMenu === null) return;
    const choice = destinationChoices[index];
    if (!choice) return;
    setInstallMenu(index);
    if (choice.tracked) return;
    setDestinationSelections((current) => {
      const selected = current[installScope] ?? selection;
      return {
        ...current,
        [installScope]: selected.includes(choice.id)
          ? selected.filter((id) => id !== choice.id)
          : [...selected, choice.id],
      };
    });
  };
  const toggleDestinationMenu = () => {
    if (!destinationChoices.length) return;
    setInstallFocus('destinations');
    setInstallMenu((current) => {
      if (current !== null) return null;
      const selected = destinationChoices.findIndex((choice) => choice.selected);
      const available = destinationChoices.findIndex((choice) => !choice.tracked);
      return selected >= 0 ? selected : Math.max(0, available);
    });
  };
  const closeInstallMenu = () => setInstallMenu(null);
  const moveInstallMenu = (direction: -1 | 1) => {
    setInstallMenu((menu) =>
      menu === null ? null : Math.max(0, Math.min(destinationChoices.length - 1, menu + direction)),
    );
  };
  const handleOptionsInput = (input: string, key: Key) => {
    if (!installResource) return;
    const tab = key.tab || input === '\t';
    if (tab) {
      closeInstallMenu();
      const controls: (typeof installFocus)[] = [];
      if (scopeChoices.length > 1) controls.push('scope');
      if (!replacing) controls.push('destinations');
      if (canReview) controls.push('review');
      controls.push('cancel');
      const index = controls.indexOf(installFocus);
      setInstallFocus(controls[cycleIndex(controls.length, index, key.shift ? -1 : 1)]);
      return;
    }
    if (installMenu !== null) {
      if (key.escape) closeInstallMenu();
      else if (key.upArrow || key.downArrow) moveInstallMenu(key.upArrow ? -1 : 1);
      else if (input === ' ') chooseDestination(installMenu);
      return;
    }
    if (key.escape) cancelOptions();
    else if (installFocus === 'scope' && (key.leftArrow || key.rightArrow)) {
      chooseScope(
        scopeChoices[cycleIndex(scopeChoices.length, scopeChoices.indexOf(installScope), key.rightArrow ? 1 : -1)],
      );
    } else if (key.return || input === ' ') {
      if (installFocus === 'destinations') toggleDestinationMenu();
      else if (installFocus === 'review') reviewOptions();
      else if (installFocus === 'cancel') cancelOptions();
    }
  };
  const failureView = actionFailure ? actionFailureModal({ ...actionFailure, page: failurePage, columns, rows }) : null;
  const handleFailureInput = (input: string, key: Key) => {
    if (key.return || key.escape || input === ' ') setActionFailure(null);
    else if (failureView && (key.pageUp || key.pageDown)) {
      const next = failureView.page + (key.pageUp ? -1 : 1);
      setFailurePage(Math.max(0, Math.min(next, failureView.pageCount - 1)));
    }
  };
  const modal = (optionsVisible: boolean) => {
    if (sourceVersionPicker) return sourceVersionsModal({ ...sourceVersionPicker, columns, rows });
    if (failureView) return failureView.frame;
    if (confirmation)
      return confirmationModal({
        confirmation,
        selectedButton: confirmationChoice,
        stage: confirmationStage,
        columns,
      });
    if (optionsVisible && installResource)
      return optionsModal({
        resource: installResource,
        scope: installScope,
        scopeChoices,
        scopeTarget: actions.targets?.[installScope],
        destinations: destinationChoices,
        ref: installRef,
        focus: installFocus,
        menu: installMenu,
        moveMenu: moveInstallMenu,
        replacing,
        scopeError,
        canReview,
        columns,
        rows,
      });
    return null;
  };
  return {
    installedResources,
    scanErrors,
    inventoryRefreshError,
    inventoryRefreshing,
    inventoryUpdatingSkills,
    inventoryUpdateNotice,
    inventoryUpdateError,
    inventoryUpdateScope,
    refreshInventory,
    reloadInventory,
    updateSkills,
    sourceVersionPicker,
    confirmation,
    actionFailure,
    handleFailureInput,
    openSourceVersions,
    openInstallOptions,
    runConfirmedAction,
    requestConfirmation,
    chooseConfirmation,
    chooseScope,
    chooseDestination,
    toggleDestinationMenu,
    closeInstallMenu,
    reviewOptions,
    cancelOptions,
    handleVersionInput,
    handleConfirmationInput,
    handleOptionsInput,
    modal,
  };
}
