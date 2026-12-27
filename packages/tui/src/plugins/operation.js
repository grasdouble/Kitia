import { Text } from 'ink';
import { createElement, useState } from 'react';

import { useKeyboardOwner } from '../dashboard/ownership.js';
import { safeText, useBlockNavigation } from '../dashboard/primitives.js';
import { DASHBOARD_THEME } from '../dashboard/theme.js';

// Runs one native operation at a time. As in the legacy TUI, nothing but its own prompts takes input until it ends:
// leaving would drop its result, or the approval it asks for later. Ctrl+C still quits.
export function useNativeOperation() {
  const [running, setRunning] = useState(null);
  useBlockNavigation(Boolean(running));
  useKeyboardOwner(Boolean(running), { blocksClicks: true });
  async function run(label, operation) {
    setRunning(label);
    try {
      return await operation();
    } finally {
      setRunning(null);
    }
  }
  return { running, run };
}

export function OperationStatus({ label }) {
  if (!label) return null;
  return createElement(Text, { color: DASHBOARD_THEME.semantic.warning }, `${safeText(label)}… Ctrl+C quits Kitia.`);
}
