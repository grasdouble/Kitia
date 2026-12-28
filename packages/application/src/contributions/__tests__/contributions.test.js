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
  for (const [change, reason, message] of [
    [{ title: 'Reviewed skill' }, 'invalid-title', /^Use a Conventional Commit title/],
    [{ title: '' }, 'invalid-message', /non-empty single-line title/],
    [{ title: `feat(skill): add ghp_${'a'.repeat(36)}` }, 'secret-message', /possible secret/],
    [{ body: 'Uses password="correct-horse-battery"' }, 'secret-message', /possible secret/],
  ]) {
    const refused = await submitContributionProposal({ ...proposal, ...change }, ports, { confirmed: true });
    assert.deepEqual([refused.submitted, refused.reason], [false, reason]);
    assert.match(refused.message, message);
  }
  await assert.rejects(prepareContributionProposal(request, ports, { body: `token: '${'x'.repeat(20)}'` }), {
    code: 'secret-message',
  });
  assert.deepEqual(await submitContributionProposal(proposal, ports, { confirmed: true }), {
    submitted: false,
    reason: 'stale-review',
  });
  assert.equal(published, false);
});

test('a proposal explains its change unless a body is given', async () => {
  const review = { repositoryPath: 'skills/tidy', files: [{ path: 'skills/tidy/SKILL.md' }], findings: [] };
  const body = async (request, inspected = review, options) =>
    (await prepareContributionProposal(request, { inspect: async () => inspected }, options)).body;
  const skill = { kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'tidy' };
  assert.equal(await body(skill), 'Adds the `skill:tidy` artifact at `skills/tidy`.');
  assert.equal(
    await body({ ...skill, mode: 'installed', installation: { verified: true, changed: true } }),
    'Proposes local changes to the `skill:tidy` artifact at `skills/tidy`.',
  );
  assert.equal(
    await body(
      { kind: 'agent', scope: 'project', mode: 'unmanaged', id: 'tidy' },
      { repositoryPath: 'agents', files: [{ path: 'agents/tidy.md' }], findings: [] },
    ),
    'Adds the `agent:tidy` artifact at `agents/tidy.md`.',
  );
  assert.equal(
    await body(
      {
        kind: 'plugin',
        mode: 'add',
        client: 'claude',
        marketplace: 'team',
        pluginName: 'fresh',
        packagePath: 'plugins/fresh',
        sourceDirectory: 'edit',
      },
      { repositoryPath: 'plugins/fresh', files: [], findings: [] },
    ),
    'Adds the `fresh` plugin at `plugins/fresh` in the `team` marketplace.',
  );
  assert.equal(await body(skill, review, { body: '' }), '');
});

test('a proposal is titled as an addition or as a fix of what it updates', async () => {
  const title = async (request) =>
    (await prepareContributionProposal(request, { inspect: async () => ({ files: [], findings: [] }) })).title;
  for (const kind of ['skill', 'agent', 'instruction']) {
    const request = { kind, scope: 'project', id: 'tidy' };
    assert.equal(await title({ ...request, mode: 'unmanaged' }), `feat(${kind}): add tidy`);
    const installation = { verified: true, changed: true };
    assert.equal(await title({ ...request, mode: 'installed', installation }), `fix(${kind}): update tidy`);
  }
  const plugin = { kind: 'plugin', client: 'claude', marketplace: 'team', sourceDirectory: 'edit' };
  assert.equal(
    await title({ ...plugin, mode: 'add', pluginName: 'fresh', packagePath: 'plugins/fresh' }),
    'feat(plugin): add fresh',
  );
  assert.equal(
    await title({
      ...plugin,
      mode: 'update',
      plugin: { verified: true, name: 'fresh', packagePath: 'plugins/fresh' },
      packagePath: 'plugins/fresh',
    }),
    'fix(plugin): update fresh',
  );
});

test('a proposal that turns out to be stale while it is sent is not reported as submitted', async () => {
  const request = { kind: 'skill', scope: 'project', mode: 'unmanaged', id: 'review' };
  const refused = { submitted: false, reason: 'stale-review' };
  const ports = { inspect: async () => ({ files: [], findings: [] }), publish: async () => refused };
  const proposal = await prepareContributionProposal(request, ports);
  assert.deepEqual(await submitContributionProposal(proposal, ports, { confirmed: true }), refused);
});
