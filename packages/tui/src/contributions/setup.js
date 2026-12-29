import { createElement as h, useRef } from 'react';

import { isAltKey, verticalStep } from '../dashboard/dialog-keys.js';
import { fitText } from '../dashboard/layout.js';
import { SelectMenu } from '../dashboard/select-field.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { Buttons, Gap, Line, Note, Screen, ScreenField } from './frame.js';

// The first step: what to publish, and where.

const fields = ['catalog', 'copy', 'directory'];

export function optionsOf({ options, directories }, field) {
  if (field === 'catalog') return options.catalogs.map(({ name, repository }) => ({ label: name, detail: repository }));
  return (field === 'copy' ? options.copies : directories).map((label) => ({ label }));
}

export const canReview = ({ options, chosen }) =>
  Boolean(options.catalogs.length) && chosen.copy >= 0 && chosen.directory >= 0;

// What a field says without a choice.
const unset = {
  catalog: { none: 'No catalog configured' },
  copy: { none: 'No local copy available', some: 'Select one local copy', changed: 'Select one changed copy' },
  directory: { none: 'No supported directory', some: 'Select a directory' },
};

function fieldValue(state, field, installed) {
  const items = optionsOf(state, field);
  const { none, some, changed } = unset[field];
  if (!items.length) return none;
  return items[state.chosen[field]]?.label ?? ((installed && changed) || some);
}

function labelsFor(installed) {
  return {
    catalog: 'Catalog',
    copy: installed ? 'Changed local copy' : 'Local copy',
    directory: installed ? 'Recorded source path' : 'Repository directory',
  };
}

export function identityLine({ scope, kind, id }) {
  return `${scope.toUpperCase()} · ${kind} · ${id}`;
}

export function screenTitle(installed) {
  return installed ? 'PROPOSE LOCAL CHANGES' : 'CONTRIBUTE TO A CATALOG';
}

function menuKey(input, key, { move, choose, close }, state) {
  if (key.escape) return close();
  if (verticalStep(key)) return move(verticalStep(key));
  if (key.return || input === ' ') choose(state.menu.field, state.menu.index);
}

function nextField(state, backwards) {
  const order = [...fields, 'cancel', ...(canReview(state) ? ['review'] : [])];
  return order[(Math.max(0, order.indexOf(state.field)) + (backwards ? order.length - 1 : 1)) % order.length];
}

function press({ field }, act) {
  if (fields.includes(field)) act.toggle(field);
  else if (field === 'cancel') act.leave();
  else act.review();
}

const activates = (input, key, { field }) =>
  key.return || input === ' ' || (verticalStep(key) > 0 && fields.includes(field));

export function setupKey(input, key, state, act) {
  if (isAltKey(key)) return;
  if (key.tab) return act.focus(nextField(state, key.shift));
  if (state.menu) return menuKey(input, key, act, state);
  if (key.escape) return act.leave();
  if (input.toLowerCase() === 'r') return act.reload();
  if (activates(input, key, state)) press(state, act);
}

export function SetupScreen({ request, state, act }) {
  const { columns } = useTerminalSize();
  const anchor = useRef(null);
  const installed = request.mode === 'installed';
  const labels = labelsFor(installed);
  const { menu } = state;
  const dropdown = (field) => {
    const enabled = optionsOf(state, field).length > 0;
    const arrow = menu?.field === field ? '▴' : '▾';
    const value = fieldValue(state, field, installed);
    return [
      h(ScreenField, {
        key: field,
        label: labels[field],
        value: enabled ? `${fitText(value, columns - 12)} ${arrow}` : value,
        focused: state.field === field,
        anchor: menu?.field === field ? anchor : undefined,
        onPress: enabled ? () => act.toggle(field) : undefined,
      }),
      h(Gap, { key: `${field}-gap` }),
    ];
  };
  const buttons = [{ label: 'Cancel', active: state.field === 'cancel', onPress: act.leave }];
  if (canReview(state)) buttons.push({ label: 'Review files', active: state.field === 'review', onPress: act.review });
  const open = menu && {
    ...act,
    items: optionsOf(state, menu.field),
    index: menu.index,
    anchor,
    isOpen: true,
    choose: (index) => act.choose(menu.field, index),
  };
  return h(
    Screen,
    { title: screenTitle(installed), menu: open && h(SelectMenu, { key: menu.field, menu: open }) },
    h(Line, { color: 'muted' }, identityLine(request)),
    h(Line, { color: 'primary', bold: true }, '1 / 3   Choose what to publish'),
    h(Gap, null),
    fields.map(dropdown),
    state.message && !state.waiting ? h(Note, { color: 'warning' }, state.message) : null,
    h(Buttons, { buttons }),
    h(
      Line,
      { color: 'muted' },
      menu
        ? '↑/↓: move · Enter: select · Esc: dismiss'
        : 'Tab: field · Enter: open or activate · R: reload · Esc: close',
    ),
  );
}
