import { pluginClientNames } from '../catalogs/installed.js';
import { safeText } from '../dashboard/safe-text.js';

// The titles, reviews and results of the changes of native plugins. No rendering here.

export const capitalized = (word) => word[0].toUpperCase() + word.slice(1);

export const clientName = (client) => pluginClientNames[client] ?? client;

const claudeScopes = ['user', 'project', 'local'];

export const installScopes = (client) => (client === 'claude' ? claudeScopes : claudeScopes.slice(0, 2));

// The cat moves faster in the waits of the offers.
export const loadingInterval = 250;

export const projectNote = 'Project writes a repository declaration; Copilot reads it next session.';

// What the change of each page is called. `panel` lists the keys of its dialogs under them, and `exits` tells the keys
// that leave the dashboard from them, as in the legacy TUI.
export const wordings = {
  manage: {
    preparing: 'Preparing native plugin action...',
    applying: 'Applying native plugin action...',
    approval: 'NATIVE APPROVAL REQUIRED',
    done: () => 'PLUGIN ACTION COMPLETE',
    failed: 'PLUGIN ACTION FAILED',
    panel: true,
    exits: 'quit',
  },
  catalog: {
    preparing: 'Preparing plugin installation...',
    applying: 'Applying native plugin action...',
    approval: 'NATIVE APPROVAL REQUIRED',
    done: ({ projectSettings }) => (projectSettings ? 'PROJECT ACTIVATION DECLARED' : 'PLUGIN INSTALLED'),
    failed: 'PLUGIN INSTALL FAILED',
    panel: true,
    exits: 'quit',
  },
  offer: {
    preparing: 'Preparing native review…',
    applying: 'Applying native operation…',
    approval: 'APPROVE NATIVE COMMAND',
    done: () => 'MARKETPLACE ACTION COMPLETE',
    failed: 'MARKETPLACE ACTION FAILED',
    panel: false,
    exits: 'interrupt',
    interval: loadingInterval,
  },
};

function effectLines({ operation, projectSettings, components }) {
  if (projectSettings) return [`Repository settings: ${projectSettings}`];
  if (operation.startsWith('marketplace-')) return [];
  return [
    `Components: ${components?.join(', ') || 'Unknown'}`,
    'Review only; not a security audit. Plugins can run code with your permissions.',
  ];
}

function reviewLines(review) {
  const { operation, id, provenance, client, scope, notice } = review;
  return [
    `${operation}: ${id}`,
    `Provenance: ${provenance}`,
    `Client: ${clientName(client)}`,
    `Scope: ${scope ?? 'No selectable scope for this action'}`,
    ...effectLines(review),
    ...(notice ? [notice] : []),
  ];
}

const marketplaceTitles = {
  'marketplace-add': { title: 'CONFIRM MARKETPLACE REGISTRATION', label: 'Register' },
  'marketplace-update': { title: 'CONFIRM REFRESH', label: 'Refresh' },
  'marketplace-remove': { title: 'CONFIRM REMOVE', label: 'Remove' },
};
const destructive = new Set(['uninstall', 'marketplace-remove']);

function confirmationTitle({ operation, projectSettings }) {
  if (marketplaceTitles[operation]) return marketplaceTitles[operation];
  if (projectSettings) return { title: 'CONFIRM PROJECT ACTIVATION', label: 'Declare' };
  return { title: `CONFIRM ${operation.toUpperCase()}`, label: capitalized(operation) };
}

// The question asked before a change: `{ title, lines, action }`. `follows` tells that the user has just accepted the
// registration it needs.
export function confirmation(review, follows) {
  const { title, label } = confirmationTitle(review);
  const separate = follows ? ['Native plugin installation requires separate confirmation.'] : [];
  return {
    title,
    lines: [...separate, ...reviewLines(review)],
    action: { label, tone: destructive.has(review.operation) ? 'danger' : 'primary' },
  };
}

// Claude runs the command only with the digest it gave for it, which is the one of the command shown here.
export function commandApproval({ message, approval }, { approval: title }) {
  return {
    title,
    lines: [...(message ? [message] : []), 'Claude requests approval for this exact command:', approval.command],
    action: { label: 'Approve', tone: 'primary' },
  };
}

// What a client said about a change: Claude in its structured result, the others in their output, if any.
export function reportedText({ message, stderr, stdout } = {}) {
  return safeText(message ?? [stderr, stdout].filter(Boolean).join('\n'))
    .replace(/\s+/g, ' ')
    .trim();
}

export function failureText({ code, marketplace, source, message }) {
  if (code !== 'MARKETPLACE_CONFLICT') return message;
  return `The native marketplace ${marketplace} conflicts with the catalog source ${source}.`;
}

export function registeredText({ registeredMarketplace, client }) {
  return `Marketplace ${registeredMarketplace} is now registered in ${clientName(client)}.`;
}

// The offers that a preview left out.
export function unverifiedLines(issues) {
  return issues.map(({ market, message }) => `${clientName(market.client)} · ${market.name}: ${message}`);
}

// `source` and what each client can do with it, before a registration.
export function registrationLines(source, clients) {
  return [
    `Source: ${source}`,
    ...clients.map(({ client, ready, scope, message }) =>
      ready
        ? `${clientName(client)}${scope ? ` (${scope} scope)` : ''}`
        : `${clientName(client)} — unavailable: ${message}`,
    ),
    'Registers the marketplace only. No plugin is installed or enabled.',
  ];
}

export function registrationOutcome({ client, ok, error, registration }) {
  const reported = reportedText((ok ? registration : error) ?? {});
  return `${clientName(client)} — ${ok ? 'Registered' : 'Failed'}${reported ? `: ${reported}` : ''}`;
}
