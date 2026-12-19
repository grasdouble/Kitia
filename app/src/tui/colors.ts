'use strict';

import { SOURCE_SYNTAX_COLORS } from '../presentation/source-preview-colors.js';
import { TERMINAL_ANSI_CODES, TERMINAL_RESOURCE_COLORS } from '../presentation/terminal-colors.js';

export const DASHBOARD_THEME = {
  semantic: {
    kind: {
      skill: 'yellow',
      agent: 'cyan',
      instruction: 'green',
      plugin: 'magenta',
    },
    ...TERMINAL_RESOURCE_COLORS,
    selectedForeground: 'whiteBright',
    catalogFreshness: {
      checking: 'cyan',
      current: 'green',
      outdated: 'yellow',
      unknown: 'gray',
    },
    accents: {
      primary: 'cyan',
      detailPanel: 'blue',
      muted: 'gray',
      label: 'white',
      neutral: 'white',
      shortcutCategory: 'magenta',
      warning: 'yellow',
      success: 'green',
      error: 'redBright',
      danger: 'redBright',
    },
    syntax: SOURCE_SYNTAX_COLORS,
    modal: {
      background: '#111827',
      foreground: '#f9fafb',
    },
  },
  terminalAnsi: {
    ...TERMINAL_ANSI_CODES,
    palette: [
      '#282c34',
      '#e06c75',
      '#b4bd69',
      '#b4bd69',
      '#81a2be',
      '#c678dd',
      '#8bbeb7',
      '#ffffff',
      '#666666',
      '#e06c75',
      '#b4bd69',
      '#b4bd69',
      '#8ab5f9',
      '#c678dd',
      '#8bbeb7',
      '#ffffff',
    ],
  },
  titleGradientStops: [
    [34, 211, 238],
    [167, 139, 250],
    [244, 114, 182],
  ],
} as const;

const { semantic } = DASHBOARD_THEME;

export function colorForKind(kind: string): string | undefined {
  const color = semantic.kind[kind as keyof typeof semantic.kind];
  return typeof color === 'string' ? color : undefined;
}

export function resolveRowColor(kind: string, selected: boolean, fallback?: string): string | undefined {
  return selected ? semantic.selected : (colorForKind(kind) ?? fallback);
}
