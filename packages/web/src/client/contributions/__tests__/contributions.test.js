import assert from 'node:assert/strict';
import test from 'node:test';

import { createWebContributionActions } from '../index.js';

test('Web preview and submit use same-origin contribution endpoints with review payloads', async () => {
  const requests = [];
  const fetcher = async (url, options) => {
    requests.push({ url, options });
    return { ok: true, json: async () => ({ submitted: url.endsWith('/submit') }) };
  };
  const request = { kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review' };
  const actions = createWebContributionActions(fetcher);
  const proposal = { request, title: 'feat(skill): add review', review: { files: [] } };
  await actions.review(request);
  await actions.submit(proposal, true);
  assert.deepEqual(
    requests.map(({ url }) => url),
    ['/api/contributions/preview', '/api/contributions/submit'],
  );
  assert.deepEqual(JSON.parse(requests[0].options.body), request);
  assert.deepEqual(JSON.parse(requests[1].options.body), { proposal, confirmed: true });
  assert.equal(requests[1].options.headers['content-type'], 'application/json');
});
