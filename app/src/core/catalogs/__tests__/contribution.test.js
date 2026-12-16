const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { contributionOptions, createContributionWorkflow } = require('../../../application/contribution.ts');
const { GitHubContributionError } = require('../contribution-github.ts');
const { parseInstruction, renderInstruction } = require('../../resources/frontmatter.ts');
const { runSourceOperation } = require('../../installations/lifecycle.ts');
const { installedFingerprint } = require('../../installations/files.ts');
const { updateSourceResources } = require('../../installations/mutations.ts');
const { readInstallState, readInstalledSourceSkills } = require('../../inventory/inventory.ts');

const REPOSITORY = 'example/catalog';
const PR_URL = `https://github.com/${REPOSITORY}/pull/42`;
const REMOTE_COMMIT = 'f'.repeat(40);

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function write(root, file, content) {
  const full = path.join(root, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

function fixture(t, options = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kitia-contribution-test-')));
  const upstream = path.join(root, 'upstream');
  const project = path.join(root, 'project');
  const user = path.join(root, 'user');
  const config = path.join(root, 'config');
  const previous = process.env.KITIA_CONFIG_DIR;
  process.env.KITIA_CONFIG_DIR = config;
  t.after(() => {
    if (previous === undefined) delete process.env.KITIA_CONFIG_DIR;
    else process.env.KITIA_CONFIG_DIR = previous;
    fs.rmSync(root, { recursive: true, force: true });
  });
  for (const folder of [upstream, project, user]) fs.mkdirSync(folder);
  git(project, 'init', '-q');
  git(upstream, 'init', '-q', '-b', 'main');
  write(upstream, 'skills/other/SKILL.md', '---\nname: other\ndescription: Other skill\n---\nOther.\n');
  for (const [file, content] of Object.entries(options.files ?? {})) write(upstream, file, content);
  git(upstream, 'add', '.');
  const trackedFiles = Object.keys(options.files ?? {});
  if (trackedFiles.length) git(upstream, 'add', '-f', '--', ...trackedFiles);
  for (const file of options.executable ?? []) git(upstream, 'update-index', '--chmod=+x', file);
  git(upstream, '-c', 'user.name=Kitia Test', '-c', 'user.email=kitia@example.invalid', 'commit', '-qm', 'initial');
  const base = git(upstream, 'rev-parse', 'HEAD');
  write(
    config,
    'catalogSources.json',
    JSON.stringify({
      catalog_version: 1,
      sources: [{ name: 'Catalog', repository: `https://github.com/${REPOSITORY}`, ...options.catalog }],
    }),
  );
  let stagedTree;
  const trees = new Map();
  function cacheTree(directory, tree) {
    if (trees.has(tree)) return;
    const entries = git(directory, 'ls-tree', '-z', tree)
      .split('\0')
      .filter(Boolean)
      .map((line) => {
        const [, mode, type, sha, relative] = line.match(/^(\d+) (\w+) ([a-f0-9]+)\t(.+)$/s);
        return { mode, type, sha, path: relative };
      });
    trees.set(tree, entries);
    for (const entry of entries) if (entry.type === 'tree') cacheTree(directory, entry.sha);
  }
  let ref;
  let remoteTree;
  let pr;
  let fork = false;
  let rejected = false;
  const writes = [];
  const scans = { reads: [], checkouts: 0 };
  const state = { base, visibility: 'public' };
  const upstreamResponse = () => ({
    full_name: REPOSITORY,
    visibility: state.visibility,
    default_branch: 'main',
    permissions: { push: !options.fork },
    allow_forking: true,
  });
  const forkResponse = () => ({
    full_name: 'contributor/catalog',
    visibility: state.visibility,
    default_branch: 'main',
    permissions: { push: true },
    parent: { full_name: REPOSITORY },
  });
  async function api(endpoint, method = 'GET', body) {
    if (method === 'GET') scans.reads.push(endpoint);
    if (endpoint === 'graphql')
      return { data: { viewer: { repositories: { nodes: [], pageInfo: { hasNextPage: false } } } } };
    if (method === 'POST') {
      writes.push([endpoint, body]);
      if (endpoint.endsWith('/forks')) {
        fork = true;
        return forkResponse();
      }
      if (endpoint.endsWith('/git/blobs')) {
        const bytes = Buffer.from(body.content, 'base64');
        return { sha: createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex') };
      }
      if (endpoint.endsWith('/git/trees')) {
        remoteTree = stagedTree;
        return { sha: remoteTree };
      }
      if (endpoint.endsWith('/git/commits')) return { sha: REMOTE_COMMIT };
      if (endpoint.endsWith('/git/refs')) {
        assert.equal(ref, undefined, 'branch must never be overwritten');
        ref = body.ref;
        return { object: { sha: REMOTE_COMMIT } };
      }
      if (endpoint === `repos/${REPOSITORY}/pulls`) {
        if (options.failOnce && !rejected) {
          rejected = true;
          throw new GitHubContributionError(503, endpoint);
        }
        pr = {
          html_url: PR_URL,
          head: {
            ref: ref.slice('refs/heads/'.length),
            sha: REMOTE_COMMIT,
            repo: { full_name: options.fork ? 'contributor/catalog' : REPOSITORY },
          },
          base: { ref: 'main' },
        };
        return pr;
      }
    } else {
      if (endpoint === 'user') return { login: 'contributor' };
      if (endpoint === `repos/${REPOSITORY}`) return upstreamResponse();
      if (endpoint === `repos/${REPOSITORY}/branches/main`) return { commit: { sha: state.base } };
      if (endpoint === 'repos/contributor/catalog' && fork) return forkResponse();
      if (endpoint.includes('/git/ref/heads/') && ref) return { object: { sha: REMOTE_COMMIT } };
      if (endpoint.endsWith(`/git/commits/${REMOTE_COMMIT}`) && remoteTree)
        return { tree: { sha: remoteTree }, parents: [{ sha: base }] };
      if (endpoint.endsWith(`/git/commits/${base}`))
        return { tree: { sha: git(upstream, 'rev-parse', `${base}^{tree}`) }, parents: [] };
      if (endpoint.startsWith(`repos/${REPOSITORY}/contents/`)) {
        const [file, ref] = endpoint.slice(`repos/${REPOSITORY}/contents/`.length).split('?ref=');
        return { type: 'file', sha: git(upstream, 'rev-parse', `${ref}:${file}`) };
      }
      const recursive = /\/git\/trees\/([^?]+)\?recursive=1$/.exec(endpoint);
      if (recursive) {
        const sha = git(upstream, 'rev-parse', decodeURIComponent(recursive[1]));
        cacheTree(upstream, sha);
        const tree = git(upstream, 'ls-tree', '-r', '-t', '-z', sha)
          .split('\0')
          .filter(Boolean)
          .map((line) => {
            const [, mode, type, sha, path] = /^(\d+) (\w+) ([a-f0-9]+)\t(.+)$/s.exec(line);
            return { mode, type, sha, path };
          });
        return { sha, tree, truncated: state.truncateIgnoreTree ?? false };
      }
      if (endpoint.includes('/git/trees/') && trees.has(endpoint.split('/').at(-1)))
        return { tree: trees.get(endpoint.split('/').at(-1)) };
      if (endpoint.startsWith(`repos/${REPOSITORY}/pulls?`)) return pr ? [pr] : [];
      if (endpoint === 'repos/contributor/catalog' || endpoint.includes('/git/ref/heads/'))
        throw new GitHubContributionError(404, endpoint);
    }
    throw new Error(`Unexpected ${method} ${endpoint}`);
  }
  const workflow = createContributionWorkflow(api, async (_target, callback) => {
    scans.checkouts++;
    const directory = fs.mkdtempSync(path.join(root, 'checkout-'));
    git(directory, 'clone', '-q', upstream, '.');
    try {
      cacheTree(directory, git(directory, 'rev-parse', 'HEAD^{tree}'));
      const result = await callback(directory);
      stagedTree = git(directory, 'write-tree', '--missing-ok');
      cacheTree(directory, stagedTree);
      return result;
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
  const advance = (file = 'README.md', content = 'Catalog notes.') => {
    write(upstream, file, content);
    git(upstream, 'add', '--', file);
    git(
      upstream,
      '-c',
      'user.name=Kitia Test',
      '-c',
      'user.email=kitia@example.invalid',
      'commit',
      '-qm',
      'advance base',
    );
    state.base = git(upstream, 'rev-parse', 'HEAD');
  };
  return { targets: { project, user }, workflow, writes, scans, state, advance, upstream, config };
}

const skillBody = '---\nname: demo\ndescription: Demo skill\n---\nInstructions.\n';
const skillCopy = '.agents/skills/demo/SKILL.md';
const skill = {
  selector: { scope: 'project', kind: 'skill', id: 'demo' },
  catalog: 'Catalog',
  copy: skillCopy,
  destination: 'skills',
  exclude: [],
};
const submission = (request, review) => ({ request, stamp: review.stamp, title: review.title, body: review.body });

test(
  'installs exact Git modes and keeps shipped default-ignored files eligible for contribution',
  { skip: process.platform === 'win32' },
  async (t) => {
    const destination = 'skills/demo';
    const runnable = 'scripts/run.sh';
    const helper = 'scripts/helper.sh';
    const contents = {
      'SKILL.md': skillBody,
      [runnable]: '#!/bin/sh\necho run\n',
      [helper]: '#!/bin/sh\necho helper\n',
      '.DS_Store': 'Shipped hidden fixture.\n',
      '__pycache__/example.txt': 'Shipped under a cache directory.\n',
      'nested/node_modules/example.txt': 'Shipped under a dependency directory.\n',
    };
    const { upstream, targets, workflow, state, writes, advance } = fixture(t, {
      files: Object.fromEntries(Object.entries(contents).map(([file, text]) => [`${destination}/${file}`, text])),
      executable: [`${destination}/${runnable}`],
    });
    const pinned = state.base;
    const pinnedTree = git(upstream, 'rev-parse', `${pinned}:${destination}`);
    // The new default branch makes the helper executable instead. Both revisions use identical bytes.
    const env = ['-c', 'user.name=Kitia Test', '-c', 'user.email=kitia@example.invalid'];
    git(upstream, 'update-index', '--chmod=-x', `${destination}/${runnable}`);
    git(upstream, 'update-index', '--chmod=+x', `${destination}/${helper}`);
    git(upstream, ...env, 'commit', '-qm', 'switch executable');
    const nativeRef = git(upstream, 'rev-parse', 'HEAD');
    const nativeTree = git(upstream, 'rev-parse', `${nativeRef}:${destination}`);
    advance();
    const resource = {
      kind: 'skill',
      id: 'demo',
      catalog: 'Catalog',
      license_status: 'MIT',
      source_repository: REPOSITORY,
      source_path: destination,
      source_ref: pinned,
      source_tree: nativeTree,
    };
    const folder = path.posix.dirname(skillCopy);
    const apiRequests = [];
    const delegate = (args) => {
      if (args[0] === 'api') {
        const match = /^repos\/example\/catalog\/git\/trees\/(.+)\?recursive=1$/.exec(args.at(-1));
        assert.ok(match);
        const object = decodeURIComponent(match[1]);
        apiRequests.push(object);
        const sha = git(upstream, 'rev-parse', object);
        const tree = git(upstream, 'ls-tree', '-r', '-z', sha)
          .split('\0')
          .filter(Boolean)
          .map((line) => {
            const [, mode, type, sha, path] = /^(\d+) (\w+) ([a-f0-9]+)\t(.+)$/s.exec(line);
            return { mode, type, sha, path };
          });
        return { status: 0, stdout: JSON.stringify({ sha, tree, truncated: false }) };
      }
      const installing = args[1] === 'install';
      if (installing) assert.equal(args[args.indexOf('--pin') + 1], pinned);
      else assert.ok(args.includes('--unpin'));
      const tree = installing ? pinnedTree : nativeTree;
      const metadata = [
        `  github-repo: ${REPOSITORY}`,
        `  github-path: ${destination}`,
        `  github-tree-sha: ${tree}`,
        installing ? `  github-pinned: ${pinned}` : '  github-ref: main',
      ].join('\n');
      for (const [file, text] of Object.entries(contents)) {
        const relative = `${folder}/${file}`;
        write(
          targets.project,
          relative,
          file === 'SKILL.md' ? text.replace('\n---\n', `\nmetadata:\n${metadata}\n---\n`) : text,
        );
        fs.chmodSync(path.join(targets.project, relative), 0o644);
      }
      return { status: 0, stdout: installing ? '' : 'Updated demo\n' };
    };
    const request = { ...skill, selector: { ...skill.selector, installed: true }, destination };
    const record = () => readInstallState(targets.project).sources.Catalog.skills.demo;
    const installed = () => readInstalledSourceSkills(targets.project, [resource]);
    const checkModes = (executables) => {
      for (const [file, text] of Object.entries(contents)) {
        const relative = `${folder}/${file}`;
        const absolute = path.join(targets.project, relative);
        const bytes = fs.readFileSync(absolute);
        if (file !== 'SKILL.md') assert.equal(bytes.toString(), text);
        const executable = executables.includes(file);
        assert.equal(Boolean(fs.statSync(absolute).mode & 0o111), executable, relative);
        assert.deepEqual(
          record().files[relative],
          {
            executable,
            sha256: createHash('sha256').update(bytes).digest('hex'),
          },
          relative,
        );
      }
    };

    runSourceOperation({ target: targets.project, action: 'install', resource }, delegate);
    checkModes([runnable]);
    assert.deepEqual(apiRequests, [`${pinned}:${destination}`]);
    assert.equal(record().source_ref, pinned);

    // Recreate a historical installation whose on-disk mode and inventory were both wrong.
    fs.chmodSync(path.join(targets.project, folder, runnable), 0o644);
    const legacy = readInstallState(targets.project);
    delete legacy.sources.Catalog.skills.demo.verified_skill_copies;
    legacy.sources.Catalog.skills.demo.files[`${folder}/${runnable}`] = installedFingerprint(
      targets.project,
      `${folder}/${runnable}`,
    );
    write(targets.project, '.agents/kitia-lock.json', JSON.stringify(legacy));
    assert.equal(record().files[`${folder}/${runnable}`].executable, false);
    updateSourceResources(installed(), targets.project, {}, delegate);

    assert.deepEqual(apiRequests, [`${pinned}:${destination}`, nativeTree]);
    checkModes([helper]);
    assert.equal(record().source_ref, undefined);
    assert.equal(record().installed_skill_trees[skillCopy], nativeTree);
    const edit = `${contents[helper]}echo edited\n`;
    write(targets.project, `${folder}/${helper}`, edit);
    assert.throws(
      () =>
        updateSourceResources(installed(), targets.project, {}, () => {
          assert.fail('an update must not overwrite edits before consent');
        }),
      { code: 'LOCAL_CONFLICT' },
    );
    assert.equal(fs.readFileSync(path.join(targets.project, folder, helper), 'utf8'), edit);
    write(targets.project, `${folder}/.DS_Store`, 'Shipped fixture changed.\n');
    fs.unlinkSync(path.join(targets.project, folder, '__pycache__/example.txt'));
    write(targets.project, `${folder}/nested/node_modules/example.txt`, 'Shipped dependency fixture changed.\n');
    write(targets.project, `${folder}/nested/node_modules/private.txt`, 'Local dependency data.\n');
    const review = await workflow.reviewContribution(targets, request);
    assert.deepEqual(
      review.files.map(({ path, change, executable }) => [path, change, executable]),
      [
        [`${destination}/.DS_Store`, 'modify', false],
        [`${destination}/__pycache__/example.txt`, 'delete', false],
        [`${destination}/nested/node_modules/example.txt`, 'modify', false],
        [`${destination}/${helper}`, 'modify', true],
      ],
    );
    assert.match(review.files.at(-1).patch, /\+echo edited/);
    assert.deepEqual(writes, []);
  },
);

function installedFixture(
  { targets, state },
  {
    kind,
    id,
    scope = 'project',
    destination,
    files,
    catalog = 'Catalog',
    repository = REPOSITORY,
    tree,
    verifiedCopies,
  },
) {
  const root = targets[scope];
  const copy = Object.keys(files)[0];
  const tracked = Object.fromEntries(
    Object.entries(files).map(([file, content]) => {
      write(root, file, content);
      return [file, { sha256: createHash('sha256').update(content).digest('hex'), executable: false }];
    }),
  );
  write(
    root,
    '.agents/kitia-lock.json',
    JSON.stringify({
      lock_version: 1,
      catalog: 'grasdouble/Kitia',
      sources: {
        [catalog]: {
          [`${kind}s`]: {
            [id]: {
              source_repository: repository,
              source_path: destination,
              source_ref: state.base,
              ...(tree ? { installed_skill_trees: { [copy]: tree } } : {}),
              ...(verifiedCopies ? { verified_skill_copies: verifiedCopies } : {}),
              files: tracked,
            },
          },
        },
      },
    }),
  );
  return { selector: { kind, id, scope, installed: true }, catalog, copy, destination, exclude: [] };
}

for (const scope of ['project', 'user']) {
  test(`eligible ${scope} skill copies include shipped ignored files but exclude ignored additions and metadata-only edits`, async (t) => {
    const destination = 'skills/demo';
    const standard = '.agents/skills/demo';
    const copilot = `${scope === 'project' ? '.github' : '.copilot'}/skills/demo`;
    const claude = '.claude/skills/demo';
    const vibe = '.vibe/skills/demo';
    const copies = [standard, copilot, claude, vibe];
    const mainFiles = {
      [`${destination}/SKILL.md`]: skillBody,
      [`${destination}/notes.md`]: 'Tracked notes.\n',
      [`${destination}/.gitignore`]: '*.local\n',
      [`${destination}/scratch.local`]: 'Ignored shipped content.\n',
    };
    const setup = fixture(t, { files: mainFiles });
    const { targets, workflow, scans, writes, state } = setup;
    const native = skillBody.replace(
      '\n---\n',
      `\nmetadata:\n  github-repo: ${REPOSITORY}\n  github-path: ${destination}\n  github-ref: main\n  github-pinned: ${state.base}\n---\n`,
    );
    const installation = installedFixture(setup, {
      kind: 'skill',
      id: 'demo',
      scope,
      destination,
      verifiedCopies: copies.map((folder) => `${folder}/SKILL.md`),
      files: Object.fromEntries(
        copies.flatMap((folder) =>
          Object.entries(mainFiles).map(([file, value]) => [
            `${folder}/${path.posix.basename(file)}`,
            file.endsWith('/SKILL.md') ? native : value,
          ]),
        ),
      ),
    });
    const root = targets[scope];
    assert.deepEqual((await workflow.contributionOptions(targets, installation.selector)).copies, []);
    write(root, `${standard}/scratch.local`, 'Changed shipped file.\n');
    write(root, `${standard}/new.local`, 'Untracked and ignored.\n');
    assert.deepEqual((await workflow.contributionOptions(targets, installation.selector)).copies, [
      `${standard}/SKILL.md`,
    ]);
    assert.deepEqual(
      (await workflow.reviewContribution(targets, installation)).files.map(({ path, change }) => [path, change]),
      [[`${destination}/scratch.local`, 'modify']],
    );
    write(root, `${standard}/scratch.local`, mainFiles[`${destination}/scratch.local`]);
    write(root, `${copilot}/SKILL.md`, native.replace('github-ref: main', `github-ref: ghp_${'a'.repeat(36)}`));
    await assert.rejects(workflow.reviewContribution(targets, { ...installation, copy: `${copilot}/SKILL.md` }), {
      code: 'NO_CHANGES',
    });
    write(root, `${claude}/new.md`, 'Eligible addition in this copy only.\n');
    fs.unlinkSync(path.join(root, vibe, 'notes.md'));
    scans.reads.length = 0;
    scans.checkouts = 0;
    const inspected = await workflow.contributionOptions(targets, installation.selector);
    assert.deepEqual(inspected.copies, [`${claude}/SKILL.md`, `${vibe}/SKILL.md`]);
    assert.equal(inspected.copyWarning, undefined);
    assert.deepEqual(scans.reads, [`repos/${REPOSITORY}`, `repos/${REPOSITORY}/branches/main`]);
    assert.equal(scans.checkouts, 1, 'all eligible copies use one default-branch checkout');
    const deletion = await workflow.reviewContribution(targets, { ...installation, copy: `${vibe}/SKILL.md` });
    assert.deepEqual(
      deletion.files.map(({ change, path }) => [change, path]),
      [['delete', `${destination}/notes.md`]],
    );
    assert.deepEqual(writes, []);
  });
}

for (const scope of ['project', 'user']) {
  test(`eligible ${scope} agent copies require explicit selection when both differ or one is uninspectable`, async (t) => {
    const destination = 'agents/review.agent.md';
    const content = '---\nname: Review\n---\nOriginal agent.\n';
    const copilot = `${scope === 'project' ? '.github' : '.copilot'}/agents/review.agent.md`;
    const claude = '.claude/agents/review.md';
    const setup = fixture(t, { files: { [destination]: content } });
    const { targets, scans, writes, workflow } = setup;
    const request = installedFixture(setup, {
      kind: 'agent',
      id: 'review',
      scope,
      destination,
      files: { [copilot]: content, [claude]: content },
    });
    assert.deepEqual((await workflow.contributionOptions(targets, request.selector)).copies, []);
    write(targets[scope], claude, content.replace('Original agent.', 'Claude edit.'));
    assert.deepEqual((await workflow.contributionOptions(targets, request.selector)).copies, [claude]);
    write(targets[scope], copilot, content.replace('Original agent.', 'Copilot edit.'));
    assert.deepEqual((await workflow.contributionOptions(targets, request.selector)).copies, [copilot, claude]);
    assert.equal((await workflow.reviewContribution(targets, request)).files[0].source, copilot);
    fs.unlinkSync(path.join(targets[scope], copilot));
    fs.mkdirSync(path.join(targets[scope], copilot));
    const mixed = await workflow.contributionOptions(targets, request.selector);
    assert.deepEqual(mixed.copies, [claude]);
    assert.match(mixed.copyWarning, /Select a verified changed copy explicitly/);
    const previousCheckouts = scans.checkouts;
    assert.deepEqual((await workflow.contributionOptions(targets, request.selector, claude)).copies, [claude]);
    assert.equal(scans.checkouts, previousCheckouts);
    const currentRequest = { ...request, copy: claude };
    const review = await workflow.reviewContribution(targets, currentRequest);
    assert.match(review.files[0].patch, /\+Claude edit/);
    assert.doesNotMatch(review.files[0].patch, /Copilot edit/);
    write(targets[scope], claude, content);
    await assert.rejects(workflow.submitContribution(targets, submission(currentRequest, review)), {
      code: 'STALE_SOURCE',
    });
    const blocked = await workflow.contributionOptions(targets, request.selector);
    assert.deepEqual(blocked.copies, []);
    assert.match(blocked.copyWarning, /No verified change is available/);
    assert.deepEqual(writes, []);
  });
}

test('eligible instructions normalize both native layouts and ignore user-scope copies', async (t) => {
  const destination = 'instructions/policy.instructions.md';
  const content = '---\napply_to: ["src/**"]\ndescription: Catalog-only\n---\nOriginal.\n';
  const copilot = '.github/instructions/policy.instructions.md';
  const claude = '.claude/rules/policy.md';
  const parsed = parseInstruction(Buffer.from(content), destination);
  const localCopilot = renderInstruction(parsed, 'applyTo').toString();
  const localClaude = renderInstruction(parsed, 'paths').toString();
  const setup = fixture(t, { files: { [destination]: content } });
  const { targets, workflow, scans, writes } = setup;
  const request = installedFixture(setup, {
    kind: 'instruction',
    id: 'policy',
    destination,
    files: { [copilot]: localCopilot, [claude]: localClaude },
  });
  assert.deepEqual((await workflow.contributionOptions(targets, request.selector)).copies, []);
  write(targets.project, copilot, localCopilot.replace('"src/**"', "'src/**'"));
  assert.deepEqual((await workflow.contributionOptions(targets, request.selector)).copies, []);
  write(targets.project, claude, localClaude.replace('Original.', 'Edited Claude body.'));
  write(targets.user, claude, localClaude.replace('Original.', 'Out-of-scope edit.'));
  assert.deepEqual((await workflow.contributionOptions(targets, request.selector)).copies, [claude]);
  write(targets.project, copilot, localCopilot.replace('Original.', 'Edited Copilot body.'));
  const before = scans.checkouts;
  assert.deepEqual((await workflow.contributionOptions(targets, request.selector)).copies, [copilot, claude]);
  assert.equal(scans.checkouts, before + 1);
  await assert.rejects(
    workflow.contributionOptions(targets, { ...request.selector, scope: 'user' }),
    /only installed in project scope/,
  );
  const review = await workflow.reviewContribution(targets, { ...request, copy: claude });
  assert.match(review.files[0].patch, /\+Edited Claude body\./);
  assert.doesNotMatch(review.files[0].patch, /Out-of-scope edit/);
  assert.deepEqual(writes, []);
});

test('installed skill contribution defaults prune local artifacts and let skill rules re-include visible files', async (t) => {
  const destination = 'skills/demo';
  const folder = path.posix.dirname(skillCopy);
  const setup = fixture(t, { files: { [`${destination}/SKILL.md`]: skillBody } });
  const {
    targets: { project },
    workflow,
    targets,
  } = setup;
  const request = installedFixture(setup, {
    kind: 'skill',
    id: 'demo',
    destination,
    verifiedCopies: [skillCopy],
    files: { [skillCopy]: skillBody },
  });
  const localFiles = [
    '.DS_Store',
    'node_modules/root.txt',
    '__pycache__/root.txt',
    'nested/.DS_Store',
    'nested/node_modules/child.txt',
    'nested/__pycache__/child.txt',
    'plain/node_modules',
    'plain/__pycache__',
    '.private/note.txt',
  ];
  for (const relative of localFiles) write(project, `${folder}/${relative}`, 'Local fixture.\n');
  const prunedRule = path.join(project, folder, 'nested/node_modules/.gitignore');
  fs.closeSync(fs.openSync(prunedRule, 'wx'));
  fs.truncateSync(prunedRule, 2 * 1024 * 1024 + 1);
  const paths = async () => {
    const review = await workflow.reviewContribution(targets, request);
    assert.equal(review.problem, undefined);
    return review.files.map(({ path }) => path.slice(destination.length + 1));
  };
  assert.deepEqual(await paths(), ['plain/__pycache__', 'plain/node_modules']);

  write(
    project,
    `${folder}/.gitignore`,
    ['!/node_modules/', '!/nested/node_modules/child.txt', '!.DS_Store', '!/.private/', '!/.private/note.txt', ''].join(
      '\n',
    ),
  );
  write(project, `${folder}/nested/.gitignore`, '!/__pycache__/\n');
  assert.deepEqual(await paths(), [
    '.gitignore',
    'nested/.gitignore',
    'nested/__pycache__/child.txt',
    'node_modules/root.txt',
    'plain/__pycache__',
    'plain/node_modules',
  ]);
  for (const relative of localFiles)
    assert.equal(fs.readFileSync(path.join(project, folder, relative), 'utf8'), 'Local fixture.\n');
  assert.equal(fs.statSync(prunedRule).size, 2 * 1024 * 1024 + 1);
});

test('verified shipped dotfiles use ordinary contribution baselines for edits and deletions', async (t) => {
  const destination = 'skills/demo';
  const folder = path.posix.dirname(skillCopy);
  const shipped = {
    'SKILL.md': skillBody,
    '.gitignore': '*.local\n',
    '.team/settings.json': '{"shared":true}\n',
    'shipped.local': 'Shipped despite the rule.\n',
  };
  const setup = fixture(t, {
    files: Object.fromEntries(Object.entries(shipped).map(([file, value]) => [`${destination}/${file}`, value])),
  });
  const { targets, workflow, scans, writes } = setup;
  const request = installedFixture(setup, {
    kind: 'skill',
    id: 'demo',
    destination,
    verifiedCopies: [skillCopy],
    files: Object.fromEntries(Object.entries(shipped).map(([file, value]) => [`${folder}/${file}`, value])),
  });
  const root = targets.project;
  write(root, `${folder}/.gitignore`, '*.local\n*.draft\n');
  fs.unlinkSync(path.join(root, folder, '.team/settings.json'));
  write(root, `${folder}/shipped.local`, 'Changed shipped contents.\n');
  write(root, `${folder}/private.local`, 'Untracked ignored contents.\n');
  write(root, `${folder}/.hidden`, 'Untracked hidden contents.\n');
  write(root, `${folder}/nested/.gitignore`, '*.txt\n');
  write(root, `${folder}/nested/private.txt`, 'Ignored by a new rule.\n');
  const review = await workflow.reviewContribution(targets, request);
  assert.equal(review.problem, undefined);
  assert.deepEqual(
    review.files.map(({ path, change }) => [path, change]),
    [
      [`${destination}/.gitignore`, 'modify'],
      [`${destination}/.team/settings.json`, 'delete'],
      [`${destination}/nested/.gitignore`, 'add'],
      [`${destination}/shipped.local`, 'modify'],
    ],
  );
  fs.unlinkSync(path.join(root, folder, '.gitignore'));
  const deletion = await workflow.reviewContribution(targets, { ...request, exclude: [`${folder}/private.local`] });
  assert.equal(deletion.files.find(({ path }) => path === `${destination}/.gitignore`)?.change, 'delete');
  assert.ok(
    !scans.reads.some((endpoint) => endpoint.endsWith('?recursive=1')),
    'verified auxiliary baselines do not need a tree lookup',
  );
  assert.deepEqual(writes, []);
});

test('installed skill ignore rules can be edited without a lock fingerprint, but cannot overwrite an upstream change', async (t) => {
  const destination = 'skills/demo';
  const upstreamRules = `${destination}/.gitignore`;
  const localRules = `${path.posix.dirname(skillCopy)}/.gitignore`;
  const rules = '*.cache\n';
  const setup = fixture(t, { files: { [`${destination}/SKILL.md`]: skillBody, [upstreamRules]: rules } });
  const { targets, workflow, scans, writes, state, advance } = setup;
  const entry = skillBody.replace(
    '\n---\n',
    `\nmetadata:\n  github-repo: ${REPOSITORY}\n  github-path: ${destination}\n  github-pinned: ${state.base}\n---\n`,
  );
  const request = installedFixture(setup, { kind: 'skill', id: 'demo', destination, files: { [skillCopy]: entry } });
  write(targets.project, localRules, rules);
  advance();
  await assert.rejects(workflow.reviewContribution(targets, request), { code: 'NO_CHANGES' });

  write(targets.project, localRules, `${rules}draft.txt\n`);
  write(targets.project, `${path.posix.dirname(skillCopy)}/draft.txt`, 'Kept local by the new rule.\n');
  const review = await workflow.reviewContribution(targets, request);
  assert.equal(review.problem, undefined);
  assert.deepEqual(
    review.files.map(({ change, path }) => [change, path]),
    [['modify', upstreamRules]],
  );
  assert.match(review.files[0].patch, /\+draft\.txt/);
  assert.ok(scans.reads.some((endpoint) => endpoint.endsWith('?recursive=1')));

  advance(upstreamRules, `${rules}upstream.txt\n`);
  const blocked = await workflow.reviewContribution(targets, request);
  assert.match(blocked.problem, /installed baseline does not match/);
  await assert.rejects(workflow.submitContribution(targets, submission(request, review)), { code: 'STALE_SOURCE' });
  assert.deepEqual(writes, []);
});

test('a deletion-only skill contribution removes only eligible ignore files from the exact per-copy tree', async (t) => {
  const destination = 'skills/demo';
  const folder = path.posix.dirname(skillCopy);
  const deleted = [
    '.gitignore',
    'allowed/__pycache__/.gitignore',
    'allowed/node_modules/.gitignore',
    'nested/.gitignore',
  ];
  const kept = [
    '.hidden/.gitignore',
    'ignored/__pycache__/.gitignore',
    'ignored/node_modules/.gitignore',
    'nested/.other',
    'missing.local',
  ];
  const setup = fixture(t, {
    files: {
      [`${destination}/SKILL.md`]: skillBody,
      ...Object.fromEntries([...deleted, ...kept].map((relative) => [`${destination}/${relative}`, 'draft.txt\n'])),
      [`${destination}/ignored/.gitignore`]: '__pycache__/\nnode_modules/\n',
    },
  });
  const { targets, workflow, scans, writes, upstream, advance } = setup;
  const tree = git(upstream, 'rev-parse', `HEAD:${destination}`);
  const request = installedFixture(setup, {
    kind: 'skill',
    id: 'demo',
    destination,
    tree,
    files: { [skillCopy]: skillBody, [`${folder}/ignored/.gitignore`]: '__pycache__/\nnode_modules/\n' },
  });
  advance();
  assert.deepEqual((await workflow.contributionOptions(targets, request.selector)).copies, [skillCopy]);
  assert.ok(scans.reads.includes(`repos/${REPOSITORY}/git/trees/${tree}?recursive=1`));
  const review = await workflow.reviewContribution(targets, request);
  assert.equal(review.problem, undefined);
  assert.deepEqual(
    review.files.map(({ change, path }) => [change, path]),
    deleted.map((file) => ['delete', `${destination}/${file}`]),
  );
  assert.match(review.files[1].patch, /deleted file mode 100644/);
  const excluded = await workflow.reviewContribution(targets, { ...request, exclude: [`${folder}/nested/.gitignore`] });
  assert.deepEqual(
    excluded.files.map(({ path }) => path),
    deleted.slice(0, -1).map((file) => `${destination}/${file}`),
  );
  write(targets.project, `${folder}/nested/.gitignore`, 'draft.txt\n');
  await assert.rejects(workflow.submitContribution(targets, submission(request, review)), { code: 'STALE_SOURCE' });
  assert.deepEqual(writes, []);
  fs.unlinkSync(path.join(targets.project, folder, 'nested/.gitignore'));
  assert.equal(await workflow.submitContribution(targets, submission(request, review)), PR_URL);
  const uploaded = writes.find(([endpoint]) => endpoint.endsWith('/git/trees'))[1].tree;
  assert.deepEqual(
    uploaded.map(({ path, sha }) => [path, sha]),
    deleted.map((file) => [`${destination}/${file}`, null]),
  );
  assert.ok(!writes.some(([endpoint]) => endpoint.endsWith('/git/blobs')), 'no replacement bytes for deletions');
});

test('missing skill rules never become deletions from a stale or unverified baseline', async (t) => {
  const destination = 'skills/demo';
  const catalogRules = `${destination}/nested/.gitignore`;
  const localRules = `${path.posix.dirname(skillCopy)}/nested/.gitignore`;
  const setup = fixture(t, { files: { [`${destination}/SKILL.md`]: skillBody, [catalogRules]: 'old.txt\n' } });
  const { targets, workflow, writes, state, upstream, advance } = setup;
  const request = installedFixture(setup, {
    kind: 'skill',
    id: 'demo',
    destination,
    tree: git(upstream, 'rev-parse', `HEAD:${destination}`),
    files: { [skillCopy]: skillBody },
  });
  state.truncateIgnoreTree = true;
  await assert.rejects(workflow.reviewContribution(targets, request), { code: 'RESOURCE_NOT_FOUND' });
  assert.match((await workflow.contributionOptions(targets, request.selector)).copyWarning, /cannot be verified/);
  state.truncateIgnoreTree = false;

  fs.mkdirSync(path.join(targets.project, localRules), { recursive: true });
  await assert.rejects(workflow.reviewContribution(targets, request), /Only regular files/);
  fs.rmdirSync(path.join(targets.project, localRules));
  if (process.platform !== 'win32') {
    fs.symlinkSync('missing-target', path.join(targets.project, localRules));
    await assert.rejects(workflow.reviewContribution(targets, request), /Symbolic links cannot be contributed/);
    fs.unlinkSync(path.join(targets.project, localRules));
  }

  advance(catalogRules, 'upstream.txt\n');
  const stale = await workflow.reviewContribution(targets, request);
  assert.match(stale.problem, /installed baseline does not match/);
  assert.deepEqual(stale.files, []);
  assert.deepEqual(writes, []);
});

test('missing skill rules introduced only upstream or recorded only in a legacy lock are not deletions', async (t) => {
  const destination = 'skills/demo';
  const folder = path.posix.dirname(skillCopy);
  const setup = fixture(t, { files: { [`${destination}/SKILL.md`]: skillBody } });
  const { targets, workflow, writes, state, advance } = setup;
  const pinnedEntry = skillBody.replace(
    '\n---\n',
    `\nmetadata:\n  github-repo: ${REPOSITORY}\n  github-path: ${destination}\n  github-pinned: ${state.base}\n---\n`,
  );
  const request = installedFixture(setup, {
    kind: 'skill',
    id: 'demo',
    destination,
    files: { [skillCopy]: pinnedEntry, [`${folder}/.gitignore`]: 'local.txt\n' },
  });
  fs.unlinkSync(path.join(targets.project, folder, '.gitignore'));
  advance(`${destination}/.gitignore`, 'new-upstream.txt\n');
  assert.deepEqual((await workflow.contributionOptions(targets, request.selector)).copies, []);
  await assert.rejects(workflow.reviewContribution(targets, request), { code: 'NO_CHANGES' });
  write(targets.project, skillCopy, skillBody);
  await assert.rejects(workflow.reviewContribution(targets, request), { code: 'RESOURCE_NOT_FOUND' });
  assert.deepEqual(writes, []);
});

test('proposes only reviewed skill updates, additions, and deletions at the recorded custom source through a fork', async (t) => {
  const destination = 'contrib/published/demo';
  const baseText = skillBody;
  const existing = 'guide.txt';
  const ignored = 'internal.log';
  const removed = 'removed.txt';
  const setup = fixture(t, {
    fork: true,
    files: {
      [`${destination}/SKILL.md`]: baseText,
      [`${destination}/${existing}`]: 'Original guide\n',
      [`${destination}/${removed}`]: 'Remove this file\n',
      [`${destination}/${ignored}`]: 'Original log\n',
      [`${destination}/.gitignore`]: '*.log\n!important.log\n/private/\n/nested/*.tmp\n__pycache__/\nnode_modules/\n',
    },
    catalog: { mode: 'custom', entries: [{ kind: 'skill', id: 'demo', path: `${destination}/SKILL.md` }] },
  });
  const { targets, workflow, writes, state } = setup;
  // This fixture represents a lock created before per-copy skill tree recording.
  const localEntry = baseText.replace(
    '\n---\n',
    `\nmetadata:\n  github-repo: https://github.com/${REPOSITORY}\n  github-path: ${destination}\n  github-pinned: ${state.base}\n---\n`,
  );
  const folder = path.posix.dirname(skillCopy);
  const request = installedFixture(setup, {
    kind: 'skill',
    id: 'demo',
    destination,
    files: {
      [skillCopy]: localEntry,
      [`${folder}/${existing}`]: 'Original guide\n',
      [`${folder}/${removed}`]: 'Remove this file\n',
      [`${folder}/${ignored}`]: 'Original log\n',
      [`${folder}/.gitignore`]: '*.log\n!important.log\n/private/\n/nested/*.tmp\n__pycache__/\nnode_modules/\n',
      [`${folder}/.local/old.md`]: 'Private legacy file\n',
      [`${folder}/nested/.old`]: 'Nested private legacy file\n',
      [`${folder}/nested/__pycache__/module.pyc`]: 'Legacy cache\n',
    },
  });
  fs.unlinkSync(path.join(targets.project, folder, '.local/old.md'));
  fs.unlinkSync(path.join(targets.project, folder, 'nested/__pycache__/module.pyc'));
  write(targets.project, `${folder}/nested/.old`, 'Changed private legacy file\n');
  await assert.rejects(workflow.reviewContribution(targets, request), { code: 'NO_CHANGES' });
  assert.deepEqual(await workflow.contributionOptions(targets, request.selector), {
    copies: [],
    catalogs: [{ name: 'Catalog', repository: `https://github.com/${REPOSITORY}` }],
    sourcePath: destination,
  });
  write(targets.project, skillCopy, localEntry.replace('Instructions.', 'Edited instructions.'));
  write(targets.project, `${folder}/${existing}`, 'New guide\n');
  fs.unlinkSync(path.join(targets.project, folder, removed));
  write(targets.project, `${folder}/${ignored}`, 'Changed ignored tracked file\n');
  write(targets.project, `${folder}/important.log`, 'Negation keeps this file\n');
  write(targets.project, `${folder}/private/file.md`, 'Ignored directory\n');
  write(targets.project, `${folder}/nested/cache.tmp`, 'Ignored nested path\n');
  write(targets.project, `${folder}/nested/.gitignore`, 'draft.md\n');
  write(targets.project, `${folder}/nested/draft.md`, 'Nested rule excludes this\n');
  write(targets.project, `${folder}/parent-ignored.txt`, 'Not excluded by parent rules\n');
  write(targets.project, '.gitignore', 'parent-ignored.txt\n');
  write(targets.project, '.agents/skills/another/SKILL.md', 'Not the selected skill\n');
  write(targets.project, `${folder}/.env`, 'password="DoNotSendThisSecret"');
  write(targets.project, `${folder}/nested/.private/new.md`, 'New private file\n');
  write(targets.project, `${folder}/nested/__pycache__/new.pyc`, 'New cache file\n');
  write(targets.project, `${folder}/nested/node_modules/new.js`, 'New dependency file\n');
  write(targets.project, `${folder}/credentials.json`, 'password="DoNotSendThisSecret"');
  const blocked = await workflow.reviewContribution(targets, request);
  assert.deepEqual(blocked.blocked, [`${folder}/credentials.json`]);
  request.exclude.push(`${folder}/credentials.json`);
  const review = await workflow.reviewContribution(targets, request);
  assert.equal(review.problem, undefined);
  assert.equal(review.repository, REPOSITORY);
  assert.equal(review.sourcePath, destination);
  assert.equal(review.createFork, true);
  assert.deepEqual(
    review.files.map(({ path, change }) => [path, change]),
    [
      [`${destination}/SKILL.md`, 'modify'],
      [`${destination}/guide.txt`, 'modify'],
      [`${destination}/important.log`, 'add'],
      [`${destination}/internal.log`, 'modify'],
      [`${destination}/nested/.gitignore`, 'add'],
      [`${destination}/parent-ignored.txt`, 'add'],
      [`${destination}/removed.txt`, 'delete'],
    ],
  );
  assert.match(review.files[0].patch, /\+Edited instructions\./);
  assert.doesNotMatch(review.files[0].patch, /github-pinned|github-repo|github-path/);
  assert.match(review.files.at(-1).patch, /deleted file mode 100644/);
  for (const relative of [
    'private',
    'nested/cache.tmp',
    'nested/draft.md',
    'nested/__pycache__',
    'nested/node_modules',
  ]) {
    assert.ok(review.excluded.includes(`${folder}/${relative}`), relative);
  }
  assert.deepEqual(writes, [], 'preview is read-only, including forks and deletions');
  assert.equal(await workflow.submitContribution(targets, submission(request, review)), PR_URL);
  const uploaded = writes.find(([endpoint]) => endpoint === 'repos/contributor/catalog/git/trees')[1].tree;
  assert.deepEqual(
    uploaded.map(({ path }) => path),
    review.files.map(({ path }) => path),
  );
  assert.equal(uploaded.at(-1).sha, null);
  assert.equal(writes.filter(([endpoint]) => endpoint.endsWith('/git/blobs')).length, 6);
  assert.match(writes.at(-1)[1].head, /^contributor:kitia\/contribute-/);
  assert.equal(
    fs.readFileSync(path.join(targets.project, skillCopy), 'utf8'),
    localEntry.replace('Instructions.', 'Edited instructions.'),
  );
  assert.equal(fs.existsSync(path.join(targets.project, folder, removed)), false);
});

test('rejects unresolved or rebound provenance, colliding additions and upstream edits without remote writes', async (t) => {
  const destination = 'skills/demo';
  const setup = fixture(t, { files: { [`${destination}/SKILL.md`]: skillBody } });
  const { workflow, targets, writes, config, advance, state, upstream } = setup;
  const selector = { ...skill.selector, installed: true };
  await assert.rejects(contributionOptions(targets, selector), /restore.*installation lock/i);
  const localEntry = skillBody.replace('\n---\n', `\nmetadata:\n  github-pinned: ${state.base}\n---\n`);
  const request = installedFixture(setup, {
    kind: 'skill',
    id: 'demo',
    destination,
    tree: git(upstream, 'rev-parse', `HEAD:${destination}`),
    files: { [skillCopy]: localEntry },
  });
  const configFile = path.join(config, 'catalogSources.json');
  const originalConfig = fs.readFileSync(configFile, 'utf8');
  fs.writeFileSync(configFile, originalConfig.replace(REPOSITORY, 'someone/different'));
  await assert.rejects(contributionOptions(targets, selector), /restore that exact GitHub catalog/i);
  fs.writeFileSync(configFile, originalConfig);
  await assert.rejects(workflow.reviewContribution(targets, { ...request, destination: 'skills/other' }), {
    code: 'STALE_SOURCE',
  });
  const localNotes = `${path.posix.dirname(skillCopy)}/notes.md`;
  advance(`${destination}/notes.md`, 'Added upstream after installation.\n');
  write(targets.project, localNotes, 'Collision\n');
  const collision = await workflow.reviewContribution(targets, request);
  assert.match(collision.problem, /already contains skills\/demo\/notes\.md/);
  fs.unlinkSync(path.join(targets.project, localNotes));
  write(targets.project, `${path.posix.dirname(skillCopy)}/new.md`, 'An unignored addition\n');
  write(targets.project, skillCopy, localEntry.replace('Instructions.', 'Local change.'));
  const cleanReview = await workflow.reviewContribution(targets, request);
  assert.equal(cleanReview.problem, undefined);
  assert.deepEqual(
    cleanReview.files.map(({ change }) => change),
    ['modify', 'add'],
  );
  advance(`${destination}/SKILL.md`, skillBody.replace('Instructions.', 'Upstream change.'));
  const conflict = await workflow.reviewContribution(targets, request);
  assert.match(conflict.problem, /installed baseline does not match/i);
  await assert.rejects(workflow.submitContribution(targets, submission(request, cleanReview)), {
    code: 'STALE_SOURCE',
  });
  assert.deepEqual(writes, []);
});

for (const kind of ['agent', 'instruction']) {
  test(`previews and publishes an installed ${kind} edit at its original path without scanning nearby files`, async (t) => {
    const isAgent = kind === 'agent';
    const id = isAgent ? 'review' : 'policy';
    const scope = isAgent ? 'user' : 'project';
    const destination = isAgent ? 'catalog/a nested directory/review.md' : 'catalog/policies/policy.md';
    const original = isAgent
      ? '---\nname: Review\n---\nOriginal.\n'
      : '---\napply_to:\n  - src/**\ndescription: Catalog-only metadata\n---\nOriginal.\n';
    const copy = isAgent ? '.claude/agents/review.md' : '.github/instructions/policy.instructions.md';
    const installed = isAgent
      ? original
      : renderInstruction(parseInstruction(Buffer.from(original), destination), 'applyTo').toString('utf8');
    const setup = fixture(t, {
      files: { [destination]: original },
      catalog: {
        mode: 'custom',
        entries: [
          { kind, id, path: destination },
          { kind: 'skill', path: 'skills/other' },
        ],
      },
    });
    const { targets, workflow, writes } = setup;
    const request = installedFixture(setup, { kind, id, scope, destination, files: { [copy]: installed } });
    write(targets[scope], copy, installed.replace('Original.', 'Edited.'));
    write(targets[scope], `${path.posix.dirname(copy)}/private.md`, 'Unrelated content\n');
    const review = await workflow.reviewContribution(targets, request);
    assert.equal(review.problem, undefined);
    assert.deepEqual(
      review.files.map(({ path, change }) => [path, change]),
      [[destination, 'modify']],
    );
    assert.match(review.files[0].patch, /\+Edited\./);
    assert.deepEqual(writes, []);
    assert.equal(await workflow.submitContribution(targets, submission(request, review)), PR_URL);
    const blobs = writes.filter(([endpoint]) => endpoint.endsWith('/git/blobs'));
    assert.equal(blobs.length, 1);
    assert.equal(Buffer.from(blobs[0][1].content, 'base64').toString('utf8'), original.replace('Original.', 'Edited.'));
  });
}

test('previews a tracked single-file deletion without proposing its neighboring files', async (t) => {
  const destination = 'agents/review.agent.md';
  const original = '---\nname: Review\n---\nOriginal.\n';
  const setup = fixture(t, { files: { [destination]: original } });
  const { targets, workflow, writes } = setup;
  const copy = '.claude/agents/review.md';
  const request = installedFixture(setup, { kind: 'agent', id: 'review', destination, files: { [copy]: original } });
  fs.unlinkSync(path.join(targets.project, copy));
  write(targets.project, '.claude/agents/unrelated.md', 'Private working file');
  const review = await workflow.reviewContribution(targets, request);
  assert.equal(review.problem, undefined);
  assert.deepEqual(
    review.files.map(({ path, change }) => [path, change]),
    [[destination, 'delete']],
  );
  assert.match(review.files[0].patch, /deleted file mode/);
  assert.deepEqual(writes, []);
  assert.equal(await workflow.submitContribution(targets, submission(request, review)), PR_URL);
  assert.equal(
    writes.some(([endpoint]) => endpoint.endsWith('/git/blobs')),
    false,
  );
  assert.deepEqual(writes.find(([endpoint]) => endpoint.endsWith('/git/trees'))[1].tree, [
    { path: destination, mode: '100644', type: 'blob', sha: null },
  ]);
});

test('reviews one skill copy, blocks secrets, and retries a branch without reposting bytes', async (t) => {
  const { targets, workflow, writes, advance } = fixture(t, { fork: true, failOnce: true });
  const companion = '.agents/skills/demo/run.sh';
  const binary = '.agents/skills/demo/icon.bin';
  const secret = '.agents/skills/demo/.env';
  const ignored = '.agents/skills/demo/ignored.txt';
  const bytes = Buffer.from([0, 255, 12]);
  write(targets.project, skillCopy, skillBody);
  write(targets.project, '.claude/skills/demo/SKILL.md', skillBody);
  write(targets.project, companion, '#!/bin/sh\necho demo\n');
  const executable = process.platform !== 'win32';
  // Windows chmod cannot set the POSIX execute bits this workflow preserves.
  if (executable) fs.chmodSync(path.join(targets.project, companion), 0o755);
  write(targets.project, binary, bytes);
  write(targets.project, secret, 'TOKEN=abcdefghijlmnopqrstuvwxyz');
  write(targets.project, '.gitignore', 'ignored.txt\n');
  write(targets.project, ignored, 'private data');
  assert.deepEqual((await contributionOptions(targets, skill.selector)).copies, [
    skillCopy,
    '.claude/skills/demo/SKILL.md',
  ]);
  const blocked = await workflow.reviewContribution(targets, skill);
  assert.deepEqual(blocked.blocked, [secret]);
  assert.equal(blocked.files.find((file) => file.source === secret).text, null);
  await assert.rejects(workflow.submitContribution(targets, submission(skill, blocked)), /secrets/i);
  assert.deepEqual(writes, []);

  const request = { ...skill, exclude: [secret] };
  const review = await workflow.reviewContribution(targets, request);
  assert.equal(review.title, 'feat(skill): add demo');
  assert.deepEqual(
    review.files.map((file) => file.path),
    ['skills/demo/SKILL.md', 'skills/demo/icon.bin', 'skills/demo/run.sh'],
  );
  assert.equal(review.files.find((file) => file.source === binary).text, null);
  assert.equal(review.files.find((file) => file.source === companion).executable, executable);
  assert.deepEqual(review.excluded, [secret, ignored]);
  assert.equal(review.createFork, true);
  for (const title of ['Add demo skill', 'feat(): add demo', 'feat(skill):  add demo', 'feat(skill): ']) {
    await assert.rejects(workflow.submitContribution(targets, { ...submission(request, review), title }), {
      code: 'INVALID_ARGUMENT',
      message: /Conventional Commit title/,
    });
  }
  assert.deepEqual(writes, []);
  const title = 'feat: add the demo skill';
  await assert.rejects(
    workflow.submitContribution(targets, { ...submission(request, review), title }),
    /branch .* is available/i,
  );
  assert.equal(writes.find(([endpoint]) => endpoint.endsWith('/git/commits'))[1].message, title);
  assert.equal(writes.filter(([endpoint]) => endpoint.endsWith('/git/refs')).length, 1);
  assert.deepEqual(
    writes.filter(([endpoint]) => endpoint.endsWith('/git/blobs')).map(([, body]) => body.content),
    [
      Buffer.from(skillBody).toString('base64'),
      bytes.toString('base64'),
      Buffer.from('#!/bin/sh\necho demo\n').toString('base64'),
    ],
  );
  assert.equal(
    writes.find(([endpoint]) => endpoint.endsWith('/git/trees'))[1].tree.find((entry) => entry.path.endsWith('run.sh'))
      .mode,
    executable ? '100755' : '100644',
  );
  advance();
  const retry = await workflow.reviewContribution(targets, request);
  assert.equal(retry.createFork, false);
  assert.notEqual(retry.baseCommit, review.baseCommit);
  assert.equal(await workflow.submitContribution(targets, { ...submission(request, retry), title }), PR_URL);
  assert.equal(await workflow.submitContribution(targets, { ...submission(request, retry), title }), PR_URL);
  assert.deepEqual(
    writes.filter(([endpoint]) => endpoint.endsWith('/pulls')).map(([, body]) => body.title),
    [title, title],
  );
  assert.equal(writes.filter(([endpoint]) => endpoint.endsWith('/git/refs')).length, 1);
  assert.equal(writes.filter(([endpoint]) => endpoint.endsWith('/git/blobs')).length, 3);
  assert.equal(writes.filter(([endpoint]) => endpoint.endsWith('/pulls')).length, 2);
  assert.equal(fs.readFileSync(path.join(targets.project, skillCopy), 'utf8'), skillBody);
});

test('refuses changed bytes, upstream base, unknown visibility, and symbolic links before all remote writes', async (t) => {
  const { targets, workflow, writes, state } = fixture(t);
  write(targets.project, skillCopy, skillBody);
  const review = await workflow.reviewContribution(targets, skill);
  write(targets.project, skillCopy, `${skillBody}Changed.`);
  await assert.rejects(workflow.submitContribution(targets, submission(skill, review)), { code: 'STALE_SOURCE' });
  write(targets.project, skillCopy, skillBody);
  const base = state.base;
  state.base = 'a'.repeat(40);
  await assert.rejects(workflow.submitContribution(targets, submission(skill, review)), { code: 'STALE_SOURCE' });
  state.base = base;
  state.visibility = undefined;
  await assert.rejects(workflow.submitContribution(targets, submission(skill, review)), /visibility/i);
  state.visibility = 'private';
  await assert.rejects(workflow.submitContribution(targets, submission(skill, review)), { code: 'STALE_SOURCE' });
  state.visibility = 'public';
  const link = path.join(targets.project, '.agents/skills/demo/link');
  if (process.platform === 'win32') fs.symlinkSync(targets.user, link, 'junction');
  else fs.symlinkSync('SKILL.md', link);
  await assert.rejects(workflow.reviewContribution(targets, skill), /symbolic link/i);
  assert.deepEqual(writes, []);
});

test('publishes a single Markdown file for user agents and project instructions in discoverable custom directories', async (t) => {
  const { targets, workflow, writes } = fixture(t, {
    files: {
      'lib/agents/sample.agent.md': '---\nname: Sample\n---\nSample.',
      'lib/policy/old.instructions.md': 'Old policy.',
      'individual/existing.agent.md': '---\nname: Existing\n---\nExisting.',
    },
    catalog: {
      mode: 'custom',
      entries: [
        { kind: 'agent', path: 'lib/agents' },
        { kind: 'agent', path: 'individual/existing.agent.md' },
        { kind: 'instruction', path: 'lib/policy' },
        { kind: 'skill', path: 'skills/other' },
      ],
    },
  });
  assert.deepEqual(await workflow.contributionDestinations('Catalog', 'skill'), []);
  assert.deepEqual(await workflow.contributionDestinations('Catalog', 'agent'), ['lib/agents']);
  const agent = {
    selector: { scope: 'user', kind: 'agent', id: 'nested/Review-Agent' },
    copy: '.claude/agents/nested/Review-Agent.md',
    catalog: 'Catalog',
    destination: 'lib/agents',
    exclude: [],
  };
  write(targets.user, agent.copy, '---\nname: Review Agent\n---\nCheck this.');
  const agentReview = await workflow.reviewContribution(targets, agent);
  assert.equal(agentReview.id, 'review-agent');
  assert.equal(agentReview.title, 'feat(agent): add review-agent');
  assert.deepEqual(
    agentReview.files.map((file) => file.path),
    ['lib/agents/Review-Agent.md'],
  );
  const instruction = {
    selector: { scope: 'project', kind: 'instruction', id: 'policy' },
    copy: '.agents/instructions/policy.md',
    catalog: 'Catalog',
    destination: 'lib/policy',
    exclude: [],
  };
  write(targets.project, instruction.copy, 'New policy.');
  const instructionReview = await workflow.reviewContribution(targets, instruction);
  assert.equal(instructionReview.title, 'feat(instruction): add policy');
  assert.deepEqual(
    instructionReview.files.map((file) => file.path),
    ['lib/policy/policy.md'],
  );
  write(targets.user, '.claude/agents/sample.md', '---\nname: Sample\n---\nDuplicates the catalog agent.');
  const duplicate = { ...agent, selector: { ...agent.selector, id: 'sample' }, copy: '.claude/agents/sample.md' };
  const rejected = await workflow.reviewContribution(targets, duplicate);
  assert.match(rejected.problem, /already contains agent:sample/i);
  await assert.rejects(
    workflow.submitContribution(targets, submission(duplicate, rejected)),
    /already contains agent:sample/i,
  );
  assert.deepEqual(writes, []);
});
