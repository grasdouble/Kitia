import { mutateNativePlugin, reviewNativePlugin } from '@grasdouble/kitia-application/plugins';
import { createElement as h, useId, useState } from 'react';

import { Dialog } from '../dashboard/dialog.js';
import { SelectField, SelectMenu, useSelectMenu } from '../dashboard/select-field.js';
import { NativeChange } from './change.js';
import { DialogLine } from './review.js';
import { capitalized, clientName, wordings } from './texts.js';

// Copilot does not tell the scope of a plugin: it belongs to the profile of the user.
export function scopeLabel({ client, scope }) {
  return scope ?? (client === 'copilot' ? 'profile' : undefined);
}

function OperationField({ operation, menu }) {
  const id = useId();
  if (!operation) return h(DialogLine, null, 'No native actions available.');
  return h(SelectField, { id, label: 'Action', value: capitalized(operation), menu });
}

function ActionDialog({ plugin, operation, menu, returned, onReview, onClose }) {
  return h(
    Dialog,
    {
      title: 'MANAGE PLUGIN',
      kind: 'options',
      start: returned ? 0 : undefined,
      hint: menu.isOpen ? '↑↓ MOVE · ENTER SELECT · TAB / ESC CLOSE' : 'TAB MOVE · ENTER / SPACE ACTIVATE · ESC BACK',
      actions: operation ? [{ label: 'Review', onActivate: onReview }] : [],
      menu: h(SelectMenu, { menu }),
      onClose,
    },
    h(DialogLine, null, plugin.id),
    h(
      DialogLine,
      { dimColor: true },
      `${clientName(plugin.client)} · ${scopeLabel(plugin) ?? 'Native scope not reported'}`,
    ),
    h(OperationField, { operation, menu }),
  );
}

// The choice of an action on an installed plugin, then its confirmation. Cancelling it comes back to the choice.
export function ManagePlugin({ plugin, marketplaceClients, onChanged, onClose }) {
  const { client, id, scope, operations } = plugin;
  const [index, choose] = useState(0);
  const [step, setStep] = useState('choice');
  const operation = operations[index];
  const menu = useSelectMenu({
    items: operations.map((name, position) => ({
      key: name,
      label: `${position === index ? '✓ ' : ''}${capitalized(name)}`,
    })),
    start: index,
    onChoose: choose,
  });
  if (step !== 'changing') {
    const onReview = () => setStep('changing');
    return h(ActionDialog, { plugin, operation, menu, returned: step === 'returned', onReview, onClose });
  }
  const request = { operation, client, id, scope };
  // The user has accepted the review: only what comes up since is asked.
  const change = {
    review: async () => [await reviewNativePlugin(request, { marketplaceClients })],
    apply: (confirm) => mutateNativePlugin(request, { marketplaceClients, confirm }),
    onApplied: onChanged,
  };
  return h(NativeChange, { change, wording: wordings.manage, onCancel: () => setStep('returned'), onClose });
}
