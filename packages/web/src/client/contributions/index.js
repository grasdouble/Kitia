async function readContributionJson(response, action) {
  try {
    return await response.json();
  } catch {
    const message = response.ok
      ? `Contribution ${action} returned invalid JSON`
      : `Contribution ${action} failed: ${response.status}`;
    throw new Error(message);
  }
}

async function contributionResponse(response, action) {
  const payload = await readContributionJson(response, action);
  if (!response.ok) throw new Error(payload.error ?? `Contribution ${action} failed: ${response.status}`);
  return payload;
}

export async function previewContributionRequest(request, fetcher = globalThis.fetch) {
  const response = await fetcher('/api/contributions/preview', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request),
  });
  return contributionResponse(response, 'preview');
}

export async function submitContributionRequest(payload, fetcher = globalThis.fetch) {
  const response = await fetcher('/api/contributions/submit', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return contributionResponse(response, 'submission');
}

export function createWebContributionActions(fetcher = globalThis.fetch) {
  return {
    review: (request) => previewContributionRequest(request, fetcher),
    preview: (proposal) => proposal.review,
    submit: (proposal, confirmed) => submitContributionRequest({ proposal, confirmed }, fetcher),
  };
}

export { renderWebContributionReview, renderWebContributionSelection } from './screen.js';
