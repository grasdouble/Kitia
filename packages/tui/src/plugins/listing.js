// A read that lasts for the session: it runs again only after `invalidate`, and a failed one is not kept.
export function createSessionRead(load) {
  let pending;
  let current;
  const invalidate = () => {
    pending = undefined;
    current = undefined;
  };
  const read = () => {
    if (pending) return pending;
    const started = Promise.resolve().then(load);
    pending = started;
    started.then(
      (value) => {
        if (pending === started) current = value;
      },
      () => {
        if (pending === started) invalidate();
      },
    );
    return started;
  };
  return { read, invalidate, current: () => current };
}

// The offers of every registered marketplace, and the inventory they come with. The dashboard reads the same inventory
// for its other pages: after the offers, it takes theirs instead of asking every client again.
export function createMarketplaceListing({ readListing, readInventory }) {
  let reloaded;
  const listing = createSessionRead(async () => {
    const value = await readListing();
    reloaded = value.inventory;
    return value;
  });
  return {
    ...listing,
    async inventory() {
      const known = reloaded;
      reloaded = undefined;
      if (known) return known;
      listing.invalidate();
      return readInventory();
    },
  };
}
