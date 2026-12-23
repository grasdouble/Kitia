import { Box, useFocusManager, useInput, useWindowSize } from 'ink';
import { createElement as h, useState } from 'react';

import { Panel, SectionTitle } from '../dashboard/chrome.js';
import { Action, Dialog, Text } from '../dashboard/primitives.js';

function revisionLabel({ ref, message }) {
  const short = ref.length > 12 ? `${ref.slice(0, 12)}…` : ref;
  return message ? `${short}  ·  ${message}` : short;
}

function chooseRevision(_input, key, revisions, selected, setSelected, onSelect) {
  if (!revisions.length) return;
  if (key.return) return onSelect(revisions[selected].ref);
  if (key.upArrow) setSelected(Math.max(0, selected - 1));
  if (key.downArrow) setSelected(Math.min(revisions.length - 1, selected + 1));
}

export function RevisionChooser({ resource, revisions = [], loading, error, onSelect, onBack }) {
  const { rows } = useWindowSize();
  const { activeId } = useFocusManager();
  const [selected, setSelected] = useState(0);
  const count = Math.max(1, rows - 16);
  const first = Math.max(0, selected - count + 1);
  useInput((input, key) => chooseRevision(input, key, revisions, selected, setSelected, onSelect), {
    isActive: !activeId && revisions.length > 0,
  });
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
      revisions.slice(first, first + count).map((revision, index) =>
        h(Action, {
          key: revision.ref,
          label: `${first + index === selected ? '› ' : '  '}${revisionLabel(revision)}`,
          selected: first + index === selected,
          onActivate: () => onSelect(revision.ref),
        }),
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
