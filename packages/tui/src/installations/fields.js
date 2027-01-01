import { Box, Text, useFocus, useFocusManager } from 'ink';
import { createElement as h, Fragment, useContext } from 'react';

import { useAnswerKeys } from '../dashboard/dialog-keys.js';
import { usePointer } from '../dashboard/pointer.js';
import { DialogText, useDashboardActive } from '../dashboard/primitives.js';
import { FieldLabel, SelectField, useSelectMenu } from '../dashboard/select-field.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';

const { semantic } = DASHBOARD_THEME;
const { background } = semantic.modal;

const scopeNames = { user: 'User', project: 'Project' };

function ScopeName({ scope, chosen, focused, onChoose }) {
  const hit = usePointer(true, onChoose);
  const colors = chosen
    ? { color: semantic.selectedForeground, backgroundColor: semantic.selected, bold: focused }
    : { color: semantic.neutral, backgroundColor: background };
  return h(Box, { ref: hit, flexShrink: 0 }, h(Text, colors, `[${scopeNames[scope]}]`));
}

// The scopes side by side. The arrows change the one in use.
export function ScopeField({ id, scopes, scope, onChange }) {
  const { isFocused } = useFocus({ id, isActive: useDashboardActive() });
  const { focus } = useFocusManager();
  useAnswerKeys(
    (_input, key) => {
      const step = Number(Boolean(key.rightArrow)) - Number(Boolean(key.leftArrow));
      if (step) onChange(scopes[(scopes.indexOf(scope) + step + scopes.length) % scopes.length]);
    },
    { isActive: isFocused },
  );
  const choose = (name) => () => {
    onChange(name);
    focus(id);
  };
  return h(
    Fragment,
    null,
    h(FieldLabel, { focused: isFocused, color: semantic.label }, 'Scope'),
    h(
      Box,
      { gap: 1 },
      scopes.map((name) =>
        h(ScopeName, { key: name, scope: name, chosen: name === scope, focused: isFocused, onChoose: choose(name) }),
      ),
    ),
  );
}

// The names of the chosen destinations, as many as fit.
function destinationSummary(destinations, width) {
  const chosen = destinations.filter(({ selected }) => selected);
  const names = chosen
    .slice(0, 2)
    .map(({ label }) => label)
    .join(', ');
  const extra = chosen.length > 2 ? ` +${chosen.length - 2}` : '';
  return names && names.length + extra.length <= width ? `${names}${extra}` : `${chosen.length} selected`;
}

// The list of destinations. The ones already installed cannot be chosen again.
export function useDestinationMenu(destinations, onToggle) {
  const chosen = destinations.findIndex(({ selected }) => selected);
  const free = destinations.findIndex(({ tracked }) => !tracked);
  return useSelectMenu({
    items: destinations.map(destinationItem),
    start: Math.max(0, chosen < 0 ? free : chosen),
    multiple: true,
    onChoose: (index) => {
      const { id, tracked } = destinations[index];
      if (!tracked) onToggle(id);
    },
  });
}

function destinationItem({ id, label, directory, scope, tracked, selected }) {
  const name = tracked ? `${label} [Installed]` : `${selected ? '✓' : '□'} ${label}`;
  return {
    key: id,
    label: `${name} · ${scope === 'user' ? '~/' : ''}${directory}/`,
    color: tracked ? semantic.warning : undefined,
  };
}

export function DestinationField({ id, destinations, menu }) {
  const { width } = useContext(DialogText);
  // The columns of the frame, its padding and the arrow.
  return h(SelectField, { id, label: 'Destinations', value: destinationSummary(destinations, width - 5), menu });
}
