import { createElement, useId } from 'react';

function matchesFilter(name, filter) {
  return name.toLowerCase().includes(filter.toLowerCase());
}
export function createLatestRequestIdentity() {
  let latest = 0;

  return {
    issue(scope) {
      latest += 1;
      return { id: latest, scope };
    },
    invalidate() {
      latest += 1;
    },
    isLatest(request, scope) {
      return request.id === latest && request.scope === scope;
    },
  };
}

export async function requestLatestInventory(scope, scan, identity) {
  const request = identity.issue(scope);

  try {
    return { request, result: await scan(scope) };
  } catch (error) {
    return { request, error };
  }
}

export function createInventoryView(primitives) {
  const { Section, Heading, Scope, Filter, Refresh, List, Item, State } = primitives;

  return function InventoryView({ scope, onScopeChange, filter, onFilterChange, items, onRefresh, state, message }) {
    const headingId = `${useId()}-inventory-heading`;
    const visibleItems = items.filter((item) => matchesFilter(item, filter));

    return createElement(
      Section,
      { 'aria-labelledby': headingId },
      createElement(Heading, { id: headingId }, 'Inventory'),
      createElement(Scope, { value: scope, onChange: onScopeChange }),
      createElement(Filter, { value: filter, onChange: onFilterChange }),
      createElement(Refresh, { onActivate: onRefresh }),
      createElement(
        List,
        null,
        visibleItems.map((item) => createElement(Item, { key: item }, item)),
      ),
      createElement(State, { state, message, count: visibleItems.length }),
    );
  };
}
