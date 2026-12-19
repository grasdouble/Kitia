import { DASHBOARD_THEME } from '../../colors.js';
import { sectionNavigationHints } from '../../components/shortcuts/shortcut-lines.mjs';
import type { DashboardSelfUpdate } from '../../contracts.js';
import { choiceGroup, compactSleepingCat, modalFrame } from '../../modals.mjs';
const { semantic } = DASHBOARD_THEME;
const MODAL_FOREGROUND = semantic.modal.foreground;

export function inventoryMigrationModal({ scopes, columns }: { scopes: string[]; columns: number }) {
  const affectedScopes = [...new Set(scopes.filter((scope) => ['project', 'user'].includes(scope)))];
  const scopeLabel = affectedScopes.length === 2 ? 'project and user inventories' : `${affectedScopes[0]} inventory`;
  return modalFrame(
    'INVENTORY MIGRATION REQUIRED',
    [
      {
        text: `Migration is required for the ${scopeLabel}.`,
        color: semantic.accents.warning,
        bold: true,
      },
      ...affectedScopes.map((scope) => ({
        text: `${scope.toUpperCase()} inventory needs migration.`,
        color: scope === 'user' ? semantic.selected : MODAL_FOREGROUND,
        bold: true,
      })),
      '',
      'Run this from the current project directory:',
      {
        text: 'npx --yes @grasdouble/kitia migrate --apply',
        color: semantic.selected,
        bold: true,
      },
      'It checks project and home inventories, skipping ones already current.',
      'Restart the dashboard after migration.',
      '',
      { text: '[ EXIT DASHBOARD ]', color: semantic.selected, bold: true },
      'ENTER / ESC TO EXIT',
    ],
    columns,
    semantic.accents.warning,
    96,
  );
}

export function onboardingModal(step: number, columns: number) {
  const navigation = sectionNavigationHints.join(' · ');
  const tour = [
    {
      title: '1/3 · CATALOG',
      description:
        'Your installed resources live here. Choose User or Project to switch scope; the list shows each resource, kind, and status. Move the selection to inspect its details.',
      shortcut: `${navigation} · A Add · G Manage Catalog · ↑ / ↓ move · F filter · D details`,
    },
    {
      title: '2/3 · ADD',
      description:
        'Add lists resources indexed by Kitia. Marketplace lists packages offered by your native clients. Select a resource with Enter to see its install options.',
      shortcut: `${navigation} · F filter · Enter select`,
    },
    {
      title: '3/3 · MANAGE CATALOG',
      description:
        'Manage the GitHub catalogs that supply resources. Refreshing updates the catalog index; it does not change installed resources.',
      shortcut: `${navigation} · R refresh selected · Shift+R refresh all`,
    },
  ][step];
  return modalFrame(
    tour.title,
    [
      tour.description,
      '',
      tour.shortcut,
      '',
      step < 2 ? 'ENTER / SPACE / → NEXT · ← BACK · ESC FINISH' : 'ENTER / SPACE / ← BACK · ESC FINISH',
    ],
    columns,
    semantic.accents.warning,
    72,
  );
}

export function versionAvailableModal(
  installedVersion: string,
  availableVersion: string,
  changelogUrl: string,
  columns: number,
  selfUpdate: DashboardSelfUpdate | null | undefined,
  selected: number,
  loadingFrame: number,
) {
  return modalFrame(
    'NEW VERSION AVAILABLE',
    [
      'A newer version of Kitia is available.',
      '',
      `Installed: ${installedVersion}`,
      `Available: ${availableVersion}`,
      '',
      'Changelog for this version:',
      changelogUrl,
      '',
      ...(selfUpdate
        ? [
            `Update the global installation with ${selfUpdate.manager}. The dashboard reopens after a successful update.`,
            choiceGroup('', ['Later', 'Update'], selected),
            'U UPDATE | ENTER SELECT | ESC CLOSE',
          ]
        : [
            selfUpdate === undefined
              ? { text: `${compactSleepingCat(loadingFrame)}  Checking the global installation…` }
              : 'If self-update is unavailable, use your original installer or rerun npx or pnpm dlx with @grasdouble/kitia@latest.',
            'ENTER / ESC CLOSE',
          ]),
    ],
    columns,
    semantic.accents.success,
    76,
  );
}
