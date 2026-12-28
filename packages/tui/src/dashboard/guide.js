import { useInput } from 'ink';
import { createElement as h } from 'react';

import { Dialog } from './dialog.js';
import { Text } from './primitives.js';

const pages = 'I Catalog · M Marketplace';
const steps = [
  {
    heading: 'CATALOG',
    text: 'Your installed resources live here. Choose User or Project to switch scope; the list shows each resource, kind, and status. Move the selection to inspect its details.',
    keys: `${pages} · A Add · G Manage Catalog · ↑ / ↓ move · F filter · D details`,
  },
  {
    heading: 'ADD',
    text: 'Add lists resources indexed by Kitia. Marketplace lists packages offered by your native clients. Select a resource with Enter to see its install options.',
    keys: `${pages} · F filter · Enter select`,
  },
  {
    heading: 'MANAGE CATALOG',
    text: 'Manage the GitHub catalogs that supply resources. Refreshing updates the catalog index; it does not change installed resources.',
    keys: `${pages} · R refresh selected · Shift+R refresh all`,
  },
];

export function DashboardGuide({ step, onStep, onClose }) {
  const last = step === steps.length - 1;
  const next = last ? onClose : () => onStep(step + 1);
  const { heading, text, keys } = steps[step];
  useInput((input, key) => {
    if (key.escape) return onClose();
    if (key.leftArrow && step > 0) onStep(step - 1);
    if (key.rightArrow || input === ' ' || key.return) next();
  });
  return h(
    Dialog,
    {
      title: `${step + 1}/${steps.length} · ${heading}`,
      tone: 'warning',
      width: 72,
      hint: last ? 'ENTER / SPACE / ← BACK · ESC FINISH' : 'ENTER / SPACE / → NEXT · ← BACK · ESC FINISH',
    },
    [text, '', keys, ''].map((line, index) => h(Text, { key: index }, line)),
  );
}
