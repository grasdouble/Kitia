export const TERMINAL_RESOURCE_COLORS = {
  selected: 'blue',
  inventoryStatus: { unmanaged: 'gray', attention: 'yellow', update: 'blue', current: 'green' },
  catalogStatus: { experimental: 'yellow', stable: 'green', deprecated: 'red', unknown: 'gray' },
  catalogRepository: { connected: 'cyan', missing: 'gray' },
  terminalKind: 'magenta',
  terminalScope: { user: 'cyan', project: 'blue' },
} as const;

export const TERMINAL_ANSI_CODES = {
  bold: '1',
  gray: '90',
  red: '31',
  green: '32',
  yellow: '33',
  blue: '34',
  magenta: '35',
  cyan: '36',
  white: '37',
  redBright: '91',
  whiteOnBlue: '97;44',
  whiteOnGray: '97;100',
} as const;
