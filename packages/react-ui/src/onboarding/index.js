import { createElement } from 'react';

export const guideSteps = [
  {
    section: 'inventory',
    title: 'Inventory',
    description: 'Inspect project and user installations, preview local files, and review updates or removals.',
  },
  {
    section: 'browse',
    title: 'Browse resources',
    description: 'Search catalog resources, review their pinned source and audit, and choose where to install them.',
  },
  {
    section: 'catalogs',
    title: 'Catalogs',
    description: 'Add, import, or refresh GitHub catalogs. Refreshing an index does not change installed files.',
  },
];

/**
 * Builds shared onboarding content over renderer-owned primitives.
 *
 * Primitive contract:
 * - Section receives { title, subtitle, closeLabel, onClose, children } and renders the host's dialog/modal.
 * - Text receives { children } and renders guide copy.
 * - Action receives { label, onActivate } and invokes onActivate using native host input.
 * @param {{
 *   Section: import('react').ComponentType<{ title: string, subtitle: string, closeLabel: string, onClose: () => void, children?: import('react').ReactNode }>,
 *   Text: import('react').ComponentType<{ children?: import('react').ReactNode }>,
 *   Action: import('react').ComponentType<{ label: string, onActivate: () => void }>
 * }} primitives
 */
export function createGettingStartedGuide({ Section, Text, Action }) {
  /**
   * @param {{ step: number, onStep: (step: number) => void, onClose: () => void }} props
   */
  return function GettingStartedGuide({ step, onStep, onClose }) {
    const current = guideSteps[step];
    const actions = [];
    if (step > 0) {
      actions.push(createElement(Action, { key: 'back', label: 'Back', onActivate: () => onStep(step - 1) }));
    }
    actions.push(
      step + 1 === guideSteps.length
        ? createElement(Action, { key: 'finish', label: 'Finish guide', onActivate: onClose })
        : createElement(Action, { key: 'next', label: 'Next', onActivate: () => onStep(step + 1) }),
    );
    return createElement(
      Section,
      {
        title: current.title,
        subtitle: `Getting started · ${step + 1} of ${guideSteps.length}`,
        closeLabel: 'Close guide',
        onClose,
      },
      createElement(Text, { key: 'description' }, current.description),
      ...actions,
    );
  };
}
