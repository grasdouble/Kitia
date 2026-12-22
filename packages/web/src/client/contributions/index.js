export async function previewContributionRequest(request, fetcher = globalThis.fetch) {
  const response = await fetcher('/api/contributions/preview', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request),
  });
  if (!response.ok) throw new Error(`Contribution preview failed: ${response.status}`);
  return response.json();
}

export async function submitContributionRequest(payload, fetcher = globalThis.fetch) {
  const response = await fetcher('/api/contributions/submit', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`Contribution submission failed: ${response.status}`);
  return response.json();
}

export function createWebContributionActions(fetcher = globalThis.fetch) {
  return {
    review: (request) => previewContributionRequest(request, fetcher),
    preview: (proposal) => proposal.review,
    submit: (proposal, confirmed) => submitContributionRequest({ proposal, confirmed }, fetcher),
  };
}
