import { createElement as h } from 'react';

import { CatalogScreen } from './screen.js';

// Each dashboard keeps its own view of the catalogs across visits.
export function createCatalogManagementScreen() {
  const memory = { current: { index: 0, query: '', sort: 'Default', showDetails: true } };
  return (props) => h(CatalogScreen, { ...props, memory });
}
