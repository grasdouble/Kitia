import { Box, useFocusManager, useInput } from 'ink';
import { createElement as h, useState } from 'react';

import { Panel, SectionTitle } from '../dashboard/chrome.js';
import { Action, Dialog, Text } from '../dashboard/primitives.js';
import { useTerminalSize } from '../dashboard/size-gate.js';
import { windowedRows, wrappedIndex } from '../dashboard/workspace.js';

function revisionLabel({ ref, message }) {
  const short = ref.length > 12 ? `${ref.slice(0, 12)}…` : ref;
  return message ? `${short}  ·  ${message}` : short;
}

function chooseRevision(_input, key, revisions, selected, setSelected, onSelect) {
  if (!revisions.length) return;
  if (key.return) return onSelect(revisions[selected].ref);
  if (key.upArrow) setSelected(wrappedIndex(selected, -1, revisions.length));
  if (key.downArrow) setSelected(wrappedIndex(selected, 1, revisions.length));
}

export function RevisionChooser({ resource, revisions = [], loading, error, onSelect, onBack }) {
  const { rows } = useTerminalSize();
  const { activeId } = useFocusManager();
  const [selected, setSelected] = useState(0);
  const count = Math.max(1, rows - 16);
  const first = Math.max(0, selected - count + 1);
  useInput(
    (input, key) => {
      // A focused row handles its own Enter. Checked for each key: Ink unsubscribes an inactive listener late.
      if (!activeId) chooseRevision(input, key, revisions, selected, setSelected, onSelect);
    },
    { isActive: revisions.length > 0 },
  );
  return h(
    Dialog,
    { title: 'RESOURCE REVISIONS', subtitle: `${resource.catalog} / ${resource.kind}:${resource.id}`, onClose: onBack },
    h(Text, null, 'Select a commit, then choose the installation scope.'),
    loading ? h(Text, null, 'Loading revisions…') : null,
    error ? h(Text, null, error.message) : null,
    !loading && !error && !revisions.length ? h(Text, null, 'No revisions found.') : null,
    h(
      Box,
      { flexDirection: 'column' },
      windowedRows(
        revisions.map((revision, index) =>
          h(Action, {
            key: revision.ref,
            label: `${index === selected ? '› ' : '  '}${revisionLabel(revision)}`,
            selected: index === selected,
            onActivate: () => onSelect(revision.ref),
          }),
        ),
        first,
        count,
      ),
    ),
    h(
      Panel,
      { tone: 'primary' },
      h(SectionTitle, null, 'SHORTCUTS'),
      h(Text, null, '↑↓ select · Enter continue · Esc back'),
    ),
  );
}
