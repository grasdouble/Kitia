import { installCatalogOffer, reviewCatalogOffer } from '@grasdouble/kitia-application/plugins';
import { createElement as h, useId, useState } from 'react';

import { Dialog } from '../dashboard/dialog.js';
import { SelectField, SelectMenu, useSelectMenu } from '../dashboard/select-field.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';
import { NativeChange } from './change.js';
import { DialogLine } from './review.js';
import { capitalized, clientName, installScopes, projectNote, wordings } from './texts.js';

const { semantic } = DASHBOARD_THEME;
const menuKeys = '↑↓ MOVE · ENTER SELECT · TAB / ESC CLOSE';
const optionKeys = 'TAB MOVE · ENTER / SPACE ACTIVATE · ESC BACK';

const marked = (chosen, label) => `${chosen ? '✓ ' : ''}${label}`;

const marketplaceOf = ({ marketplace, id }) => marketplace ?? id.slice(id.lastIndexOf('@') + 1);

function useOptions(offers) {
  const [index, setIndex] = useState(0);
  const [wanted, setScope] = useState('user');
  const offer = offers[index];
  const scopes = installScopes(offer.client);
  const scope = scopes.includes(wanted) ? wanted : scopes[0];
  const clientMenu = useSelectMenu({
    items: offers.map((entry, position) => ({
      key: entry.client,
      label: `${marked(position === index, clientName(entry.client))} · ${marketplaceOf(entry)}`,
    })),
    start: index,
    onChoose: (position) => {
      setIndex(position);
      if (!installScopes(offers[position].client).includes(scope)) setScope('user');
    },
  });
  const scopeMenu = useSelectMenu({
    items: scopes.map((name) => ({ key: name, label: marked(name === scope, capitalized(name)) })),
    start: scopes.indexOf(scope),
    onChoose: (position) => setScope(scopes[position]),
  });
  return { offer, scope, clientMenu, scopeMenu };
}

function OptionsDialog({ group, options, returned, onValidate, onClose }) {
  const { offer, scope, clientMenu, scopeMenu } = options;
  const id = useId();
  const open = [clientMenu, scopeMenu].find(({ isOpen }) => isOpen);
  const catalog = offer.catalog ?? group.catalog ?? '';
  return h(
    Dialog,
    {
      title: 'INSTALL OPTIONS',
      kind: 'options',
      hint: null,
      start: returned ? 0 : undefined,
      actions: [{ label: 'Validate', onActivate: onValidate }],
      footer: h(DialogLine, { dimColor: true }, open ? menuKeys : optionKeys),
      menu: open && h(SelectMenu, { menu: open }),
      onClose,
    },
    h(DialogLine, null, `${catalog.toUpperCase()} / plugin:${group.name}`),
    h(SelectField, { id: `${id}client`, label: 'Client', value: clientName(offer.client), menu: clientMenu }),
    h(SelectField, { id: `${id}scope`, label: 'Scope', value: capitalized(scope), menu: scopeMenu }),
    offer.client === 'copilot' && scope === 'project'
      ? h(DialogLine, { wraps: true, color: semantic.warning }, projectNote)
      : null,
    h(DialogLine, { dimColor: true }, `Marketplace: ${marketplaceOf(offer)}`),
    h(DialogLine, { color: semantic.warning }, 'The native client selects the installed version.'),
  );
}

// Where to install a plugin of a catalog, opened from Add, then its confirmation. Cancelling it comes back here.
export function CatalogPluginInstall({ group, marketplaceClients, onChanged, onBack }) {
  const options = useOptions(group.offers);
  const [step, setStep] = useState('options');
  if (step !== 'changing') {
    const onValidate = () => setStep('changing');
    return h(OptionsDialog, { group, options, returned: step === 'returned', onValidate, onClose: onBack });
  }
  const { offer, scope } = options;
  const change = {
    review: () => reviewCatalogOffer(offer, scope, { marketplaceClients }),
    apply: (confirm) => installCatalogOffer(offer, scope, { marketplaceClients, confirm }),
    onApplied: onChanged,
  };
  return h(NativeChange, { change, wording: wordings.catalog, onCancel: () => setStep('returned'), onClose: onBack });
}
