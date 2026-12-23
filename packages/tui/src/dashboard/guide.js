import { guideSteps } from '@grasdouble/kitia-react-ui/onboarding';
import { Box, useFocusManager, useInput } from 'ink';
import { createElement as h } from 'react';

import { Panel, SectionTitle } from './chrome.js';
import { Action, Dialog, Text } from './primitives.js';

const headings = ['CATALOG', 'ADD', 'MANAGE CATALOG'];
const hints = [
  '1 User / 2 Project · ↑↓ select · A Add · G Manage Catalog',
  'F filter · ↑↓ select · Enter install · P preview · V revisions',
  'A add · P presets · I import · X export · Shift-R refresh all',
];

export function DashboardGuide({ step, onStep, onClose }) {
  const { activeId } = useFocusManager();
  const last = step === guideSteps.length - 1;
  const next = last ? onClose : () => onStep(step + 1);
  const back = step > 0 ? () => onStep(step - 1) : undefined;
  useInput((input, key) => {
    if (key.leftArrow) back?.();
    if (key.rightArrow || input === ' ' || (key.return && !activeId)) next();
  });
  return h(
    Dialog,
    { title: `${step + 1}/${guideSteps.length} · ${headings[step]}`, closeLabel: 'Close guide', onClose },
    h(Text, null, guideSteps[step].description),
    h(Box, { marginY: 1 }, h(Text, null, hints[step])),
    h(
      Panel,
      { tone: 'primary' },
      h(SectionTitle, null, 'SHORTCUTS'),
      h(Text, null, '← back · → next · Esc close'),
      h(
        Box,
        { gap: 1, flexWrap: 'wrap' },
        back ? h(Action, { label: 'Back', onActivate: back }) : null,
        h(Action, { label: last ? 'Finish guide' : 'Next', onActivate: next }),
      ),
    ),
  );
}
