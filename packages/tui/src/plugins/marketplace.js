import { readNativeMarketplaceListing, readNativePluginInventory } from '@grasdouble/kitia-application/plugins';
import { initialInventoryView } from '@grasdouble/kitia-react-ui/dashboard';
import { createElement as h, useState } from 'react';

import { InstalledPlugins } from './installed.js';
import { createMarketplaceListing } from './listing.js';
import { ManageMarketplaces } from './management.js';
import { MarketplaceOffers } from './offers.js';

// As in the legacy TUI, the other scope starts from no search, order or selection.
function scopeSwitch({ scope, switchScope }, setView) {
  return (next) => {
    if (next === scope) return;
    setView((view) => ({
      ...view,
      filter: initialInventoryView.filter,
      selected: undefined,
      selectedPlugin: undefined,
    }));
    switchScope(next);
  };
}

// The Marketplace tab, and the inventory of its clients, which the other pages of the dashboard read too.
export function createMarketplacePage(ports) {
  const { marketplaceClients } = ports;
  const listing = createMarketplaceListing({
    readListing: () => readNativeMarketplaceListing({ marketplaceClients }),
    readInventory: () => readNativePluginInventory(marketplaceClients),
  });

  function Marketplace({ view: [view, setView], operations, refreshPlugins, pluginInventory, ...props }) {
    const [page, open] = useState('installed');
    const onBack = () => open('installed');
    if (page === 'offers')
      return h(MarketplaceOffers, {
        ...ports,
        listing,
        refreshPlugins,
        onBack,
        onInspected: operations.showInspection,
      });
    if (page === 'management') return h(ManageMarketplaces, { ...ports, listing, refreshPlugins, onBack });
    return h(InstalledPlugins, {
      marketplaceClients,
      inventory: pluginInventory,
      scope: props.scope,
      switchScope: scopeSwitch(props, setView),
      view,
      setView,
      refreshPlugins,
      openOffers: () => open('offers'),
      openManager: () => open('management'),
    });
  }

  return { Marketplace, pluginInventory: listing.inventory };
}
