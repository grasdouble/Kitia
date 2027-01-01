import { mutateNativePlugin, reviewNativePlugin } from '@grasdouble/kitia-application/plugins';
import { createElement as h, useContext, useEffect, useState } from 'react';

import { Busy } from '../dashboard/dialog.js';
import { HostStatements } from '../dashboard/statements.js';
import { NativeChange } from './change.js';
import { installableOffers, marketLabel, previewableOffers } from './offer-list.js';
import { ChoiceDialog, PluginReview } from './review.js';
import {
  capitalized,
  clientName,
  installScopes,
  loadingInterval,
  projectNote,
  unverifiedLines,
  wordings,
} from './texts.js';

const failedTitle = wordings.offer.failed;

export function ActionFailure({ message, onClose }) {
  return h(PluginReview, { title: failedTitle, lines: [message], tone: 'danger', exits: 'interrupt', onClose });
}

export function OfferIssues({ issues, onClose }) {
  const title = 'NATIVE CLIENT AND MARKETPLACE ISSUES';
  return h(PluginReview, { title, lines: issues, tone: 'danger', exits: 'interrupt', onClose });
}

function OfferInstall({ offer: { market, plugin }, scope, marketplaceClients, onChanged, onClose }) {
  const { client, id } = plugin;
  const request = { operation: 'install', client, id, scope, sourceRepository: market.source };
  const change = {
    review: async () => [await reviewNativePlugin(request, { marketplaceClients })],
    apply: (confirm) => mutateNativePlugin(request, { marketplaceClients, confirm }),
    onApplied: onChanged,
  };
  return h(NativeChange, { change, wording: wordings.offer, onCancel: onClose, onClose });
}

// The client when several offer the plugin, the scope, then the confirmation. Cancelling any of them closes.
export function InstallOffer({ group, onClose, ...props }) {
  const offers = installableOffers(group);
  const [offer, setOffer] = useState(offers.length === 1 ? offers[0] : undefined);
  const [scope, setScope] = useState();
  if (!offer) {
    return h(ChoiceDialog, {
      key: 'client',
      title: 'INSTALL PLUGIN',
      prompt: 'Choose a client and its registration:',
      options: offers.map(({ market }) => ({ label: marketLabel(market) })),
      onChoose: (index) => setOffer(offers[index]),
      onClose,
    });
  }
  if (scope) return h(OfferInstall, { ...props, offer, scope, onClose });
  const { client } = offer.plugin;
  const scopes = installScopes(client);
  return h(ChoiceDialog, {
    key: 'scope',
    title: 'INSTALL OPTIONS',
    prompt: 'Choose install scope:',
    options: scopes.map((name) => ({ label: capitalized(name) })),
    note: (index) => (client === 'copilot' && scopes[index] === 'project' ? projectNote : undefined),
    onChoose: (index) => setScope(scopes[index]),
    onClose,
  });
}

function variantOption({ offers }) {
  const [{ path, repository }] = offers;
  return {
    label: repository ? `${repository}/${path}` : path,
    details: offers.map((offer) => {
      const place = offer.path === path ? '' : `${offer.path} · `;
      return `${place}${offer.manifest} · ${clientName(offer.market.client)}`;
    }),
  };
}

// What the audit report of a package starts with.
function noticesOf({ offer, inspection, issues }) {
  const external = offer.repository
    ? [
        `Package source: ${inspection.root}`,
        'Only committed package files were inspected, not marketplace configuration or remote services.',
      ]
    : [];
  return [...external, ...unverifiedLines(issues).map((line) => `Not previewed — ${line}`)];
}

function requireInspected(result) {
  const { inspection, variants = [], issues } = result;
  if (inspection || variants.length) return result;
  throw new Error(unverifiedLines(issues).join('\n') || 'Select an available marketplace offer.');
}

// Reads the package of an offer, and gives it to `onInspected`. Clients can take a plugin from different packages: the
// user then chooses one.
export function PreviewOffer({ group, inspectOffers, onInspected, onClose }) {
  const { readingPlugin } = useContext(HostStatements);
  const [step, setStep] = useState({ message: readingPlugin });
  const read = async (offers, pin, left = []) => {
    try {
      const result = requireInspected(await inspectOffers(offers, pin));
      const issues = [...left, ...result.issues];
      if (!result.inspection) return setStep({ ...result, issues });
      const { market, plugin } = result.offer;
      const resource = { kind: 'plugin', catalog: market.name, id: plugin.id };
      onInspected(resource, { ...result.inspection, notices: noticesOf({ ...result, issues }) });
    } catch (error) {
      setStep({ failure: error.message });
    }
  };
  useEffect(() => void read(previewableOffers(group)), []);
  const { message, failure, variants, issues } = step;
  if (message) return h(Busy, { interval: loadingInterval }, message);
  if (failure) return h(ActionFailure, { message: failure, onClose });
  return h(ChoiceDialog, {
    title: 'PREVIEW / AUDIT',
    prompt: 'Choose a verified package source:',
    options: variants.map(variantOption),
    onChoose: (index) => {
      const { offers, pin } = variants[index];
      setStep({ message: 'Loading plugin source…' });
      void read(offers.slice(0, 1), pin, issues);
    },
    onClose,
  });
}
