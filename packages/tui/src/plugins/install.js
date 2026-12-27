import { createElement } from 'react';

import { Action, Box } from '../dashboard/primitives.js';
import { renderCatalogPluginTargets } from './native.js';
import { MarketplaceBack } from './workspace.js';

// The clients and scopes a catalog plugin can be installed to, opened from Add.
export function CatalogPluginInstall({ onBack, ...props }) {
  return createElement(
    Box,
    null,
    renderCatalogPluginTargets(props),
    // Escape, unless a prompt of the list owns it.
    createElement(MarketplaceBack, { onBack }),
    createElement(Action, { label: 'Back', onActivate: onBack }),
  );
}
