import assert from 'node:assert/strict';
import test from 'node:test';

import { prepareContributionProposal, submitContributionProposal } from '../index.js';

test('proposal preview reviews exact changes and submission refuses unsafe content without remote effects', async () => {
  const request = { kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review' };
  const calls = [];
  const ports = {
    inspect: async () => ({
      files: [{ path: 'SKILL.md', change: 'add', text: 'review' }],
      findings: [],
      base: 'a'.repeat(40),
      repository: 'owner/repo',
    }),
    publish: async (proposal) => {
      calls.push(proposal);
      return { url: 'https://github.com/owner/repo/pull/1' };
    },
  };
  const proposal = await prepareContributionProposal(request, ports);
  assert.deepEqual(proposal.review.files, [{ path: 'SKILL.md', change: 'add', text: 'review' }]);
  for (const options of [undefined, {}, { confirmed: false }]) {
    assert.deepEqual(await submitContributionProposal(proposal, ports, options), {
      submitted: false,
      reason: 'confirmation-required',
    });
  }
  assert.equal(calls.length, 0);
  assert.deepEqual(await submitContributionProposal(proposal, ports, { confirmed: true }), {
    submitted: true,
    pullRequest: { url: 'https://github.com/owner/repo/pull/1' },
  });
  assert.equal(calls.length, 1);
});

test('installed-copy and native plugin add/update proposals preserve operation identity for the adapter', async () => {
  const requests = [
    { kind: 'agent', scope: 'user', mode: 'installed', installation: { verified: true, changed: true } },
    { kind: 'plugin', mode: 'add', packagePath: 'plugins/review', pluginName: 'review' },
    {
      kind: 'plugin',
      mode: 'update',
      packagePath: 'plugins/review',
      plugin: { verified: true, packagePath: 'plugins/review', name: 'review' },
    },
  ];
  const inspected = [];
  const ports = {
    inspect: async (request) => {
      inspected.push(request);
      return { files: [], findings: [] };
    },
  };
  for (const request of requests) await prepareContributionProposal(request, ports, { previewOnly: true });
  assert.deepEqual(inspected, requests);
});

test('preview-only and blocked content never invoke remote publishing', async () => {
  let published = false;
  const ports = {
    inspect: async () => ({ files: [], findings: [{ code: 'secret' }] }),
    publish: async () => {
      published = true;
    },
  };
  await assert.rejects(
    () => prepareContributionProposal({ kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'x' }, ports),
    { code: 'blocked-review' },
  );
  assert.equal(published, false);
});

test('submission rejects an edited non-conventional title and a stale source review', async () => {
  const request = { kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review' };
  let published = false;
  const ports = {
    inspect: async () => ({
      files: [{ path: 'SKILL.md', change: 'add' }],
      findings: [],
      repository: 'owner/repo',
      baseBranch: 'main',
      base: 'a'.repeat(40),
    }),
    isCurrent: async () => false,
    publish: async () => {
      published = true;
      return { url: 'pull/1' };
    },
  };
  const proposal = await prepareContributionProposal(request, ports);
  assert.deepEqual(
    await submitContributionProposal({ ...proposal, title: 'Reviewed skill' }, ports, { confirmed: true }),
    { submitted: false, reason: 'invalid-title' },
  );
  assert.deepEqual(await submitContributionProposal(proposal, ports, { confirmed: true }), {
    submitted: false,
    reason: 'stale-review',
  });
  assert.equal(published, false);
});
