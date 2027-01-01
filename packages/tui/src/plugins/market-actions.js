import {
  refreshNativeMarketplace,
  registerNativeMarketplace,
  removeNativeMarketplace,
  reviewMarketplaceRegistration,
  reviewNativeMarketplace,
} from '@grasdouble/kitia-application/plugins';
import { createElement as h, useState } from 'react';

import { NativeChange } from './change.js';
import { ActionFlow, withRefresh } from './flow.js';
import { marketLabel } from './offer-list.js';
import { ChoiceDialog } from './review.js';
import { TextDialog } from './text-dialog.js';
import { clientName, registrationLines, registrationOutcome, wordings } from './texts.js';

const wording = wordings.offer;
const clients = ['claude', 'copilot', 'omp'];

// Chooses the registration to change when several clients have the marketplace.
export function PickRegistration({ title, registrations, onClose, children }) {
  const [market, pick] = useState(registrations.length === 1 ? registrations[0] : undefined);
  if (market) return children(market);
  return h(ChoiceDialog, {
    title,
    prompt: 'Choose a client and its registration:',
    options: registrations.map((entry) => ({ label: marketLabel(entry) })),
    onChoose: (index) => pick(registrations[index]),
    onClose,
  });
}

const changes = {
  refresh: { title: 'REFRESH MARKETPLACE', operation: 'marketplace-update', apply: refreshNativeMarketplace },
  remove: { title: 'REMOVE MARKETPLACE', operation: 'marketplace-remove', apply: removeNativeMarketplace },
};

export function ChangeMarketplace({ kind, registrations, marketplaceClients, onChanged, onClose }) {
  const { title, operation, apply } = changes[kind];
  return h(PickRegistration, { title, registrations, onClose }, ({ client, registrationId }) => {
    const change = {
      review: async () => [
        await reviewNativeMarketplace({ operation, client, registrationId }, { marketplaceClients }),
      ],
      apply: () => apply(client, registrationId, { marketplaceClients }),
      onApplied: onChanged,
    };
    return h(NativeChange, { change, wording, onCancel: onClose, onClose });
  });
}

function toggled(chosen, client) {
  return chosen.includes(client) ? chosen.filter((entry) => entry !== client) : [...chosen, client];
}

function ClientsDialog({ source, available, onContinue, onClose }) {
  const [chosen, choose] = useState([]);
  const options = available.map((client) => ({
    label: `${chosen.includes(client) ? '[x]' : '[ ]'} ${clientName(client)}`,
  }));
  return h(ChoiceDialog, {
    title: 'REGISTER MARKETPLACE',
    prompt: source,
    cut: true,
    options: chosen.length ? [...options, { label: 'Continue to review' }] : options,
    keys: '↑↓ move · Space toggle · Esc cancel',
    onChoose: (index) => {
      if (index < available.length) choose(toggled(chosen, available[index]));
      else onContinue(available.filter((client) => chosen.includes(client)));
    },
    onClose,
  });
}

// A client that cannot register the source is told in the review, and does not stop the others.
async function register({ source, selected, ports, onChanged }, { ask, wait }) {
  const reviews = await reviewMarketplaceRegistration(source, selected, ports);
  const lines = registrationLines(source, reviews);
  const ready = reviews.filter((review) => review.ready).map(({ client }) => client);
  if (!ready.length) return { title: 'REGISTRATION UNAVAILABLE', lines, ok: false };
  const action = { label: 'Register', tone: 'primary' };
  if (!(await ask({ title: 'CONFIRM REGISTRATION', lines, action }))) return undefined;
  wait('Registering marketplace…');
  const registered = await registerNativeMarketplace(source, ready, ports);
  const outcomes = reviews.map(
    ({ client, message }) =>
      registered.find((outcome) => outcome.client === client) ?? { client, ok: false, error: { message } },
  );
  const title = 'MARKETPLACE REGISTRATION RESULTS';
  const result = { title, lines: outcomes.map(registrationOutcome), ok: outcomes.every(({ ok }) => ok) };
  return withRefresh(result, onChanged, title);
}

// Asks for a source when it is not known yet, then for the clients that take it. Cancelling closes.
export function RegisterMarketplace({ target, available = clients, marketplaceClients, onChanged, onClose }) {
  const [source, setSource] = useState(target);
  const [selected, select] = useState();
  if (!source) {
    return h(TextDialog, {
      title: 'REGISTER MARKETPLACE',
      label: 'Marketplace URL, repository or directory',
      onSubmit: setSource,
      onClose,
    });
  }
  if (!selected) return h(ClientsDialog, { source, available, onContinue: select, onClose });
  return h(ActionFlow, {
    run: (host) => register({ source, selected, ports: { marketplaceClients }, onChanged }, host),
    wording: { ...wording, preparing: 'Preparing marketplace registration…' },
    onCancel: onClose,
    onClose,
  });
}
