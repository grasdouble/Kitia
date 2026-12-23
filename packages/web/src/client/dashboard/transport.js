export function createSessionFetch(secret, fetcher = globalThis.fetch) {
  return (input, options) => {
    const headers = new Headers(options?.headers);
    headers.set('Authorization', `Bearer ${secret}`);
    return fetcher(input, { ...options, headers, credentials: 'same-origin' });
  };
}

export function workspaceActions(fetcher) {
  const methods = [
    'session',
    'migrations',
    'checkVersion',
    'requestUpdate',
    'inventory',
    'browse',
    'catalogs',
    'localInspection',
    'sourceInspection',
    'history',
    'review',
    'reviewRemoval',
    'confirmRemoval',
    'apply',
    'cancel',
    'catalogAdd',
    'catalogPreset',
    'catalogEdit',
    'catalogRemove',
    'catalogRefresh',
    'catalogRefreshAll',
    'catalogExport',
    'catalogImport',
  ];
  return Object.fromEntries(
    methods.map((action) => [
      action,
      async (payload) => {
        const response = await fetcher('/api/dashboard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, payload }),
        });
        const result = await response.json();
        if (!response.ok) throw Object.assign(new Error(result.error), { reviewConflict: result.reviewConflict });
        return result;
      },
    ]),
  );
}
