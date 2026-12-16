'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { afterEach, test } = require('node:test');
const { checkInstalledResources } = require('../checks.ts');
const { recordSourceInstallation, readInstalledSourceSkills } = require('../inventory.ts');
const { installedFingerprint } = require('../../installations/files.ts');
const { updateSourceResources } = require('../../installations/mutations.ts');

const pinnedRef = 'a'.repeat(40);
const catalog = 'sample-catalog';
const resource = {
  catalog,
  id: 'shared-id',
  kind: 'skill',
  description: 'Tracked skill',
  source_repository: 'example/resources',
  source_path: 'skills/shared-id',
  source_ref: pinnedRef,
  license_status: 'MIT',
};
const unrelatedResources = [
  {
    catalog,
    id: resource.id,
    kind: 'agent',
    description: 'Catalog agent',
    source_repository: 'example/resources',
    source_path: 'agents/shared-id.agent.md',
    source_ref: pinnedRef,
    license_status: 'MIT',
  },
  {
    catalog,
    id: resource.id,
    kind: 'instruction',
    description: 'Catalog instruction',
    source_repository: 'example/resources',
    source_path: 'instructions/shared-id.instructions.md',
    source_ref: pinnedRef,
    license_status: 'MIT',
    apply_to: ['claude', 'copilot'],
  },
];
const skillDirectories = {
  standard: { project: '.agents/skills', user: '.agents/skills' },
  copilot: { project: '.github/skills', user: '.copilot/skills' },
  claude: { project: '.claude/skills', user: '.claude/skills' },
};
let temporary;

afterEach(() => {
  if (temporary) fs.rmSync(temporary, { recursive: true, force: true });
  temporary = undefined;
});

for (const order of ['skill-first', 'skill-last']) {
  for (const scope of ['project', 'user']) {
    for (const selected of [['standard'], ['copilot'], ['claude'], ['standard', 'copilot', 'claude']]) {
      test(`mixed-kind catalog identity keeps tracked ${scope} ${selected.join('+')} skill when ${order}`, () => {
        temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'kitia-inventory-identity-'));
        const target = path.join(temporary, 'target');
        fs.mkdirSync(target);
        for (const destination of selected) {
          const directory = skillDirectories[destination][scope];
          const relativePath = `${directory}/shared-id/SKILL.md`;
          const skillFile = path.join(target, relativePath);
          fs.mkdirSync(path.dirname(skillFile), { recursive: true });
          fs.writeFileSync(
            skillFile,
            [
              '---',
              'name: shared-id',
              'description: Tracked skill',
              'metadata:',
              '  github-repo: "https://github.com/example/resources"',
              '  github-path: "skills/shared-id"',
              `  github-pinned: "${pinnedRef}"`,
              '---',
              '',
              'Tracked skill body.',
              '',
            ].join('\n'),
          );
          recordSourceInstallation(
            resource,
            target,
            relativePath,
            new Map([[relativePath, installedFingerprint(target, relativePath)]]),
            { followsUpstream: false, installedTree: 'c'.repeat(40) },
          );
        }

        const catalogResources =
          order === 'skill-first' ? [resource, ...unrelatedResources] : [...unrelatedResources, resource];
        const installed = readInstalledSourceSkills(target, catalogResources, { catalog });
        assert.equal(installed.length, 1);
        assert.deepEqual(
          installed.map(({ resource: item }) => ({
            kind: item.kind,
            id: item.id,
            catalog: item.catalog,
          })),
          [{ kind: 'skill', id: resource.id, catalog }],
        );
        assert.equal(installed[0].removed, false);
        assert.deepEqual(
          installed[0].installations.map(({ destination }) => destination),
          selected,
        );
        assert.ok(
          installed[0].installations.every(({ provenanceMatches, ref }) => provenanceMatches && ref === pinnedRef),
        );

        const checked = checkInstalledResources(target, catalogResources, {
          catalog,
          scope,
        });
        assert.equal(checked.resources.length, 1);
        assert.equal(checked.resources[0].kind, 'skill');
        assert.equal(checked.resources[0].status, 'current');
        assert.ok(!checked.resources[0].issues?.some(({ code }) => code === 'REMOVED_FROM_CATALOG'));
        assert.ok(!checked.messages.some((message) => message.includes('Removed from catalog')));
        const installedFiles = installed[0].installations.map(({ path: relativePath }) => [
          relativePath,
          fs.readFileSync(path.join(target, relativePath), 'utf8'),
        ]);
        updateSourceResources(installed, target, { scope }, () => ({
          status: 0,
          stderr: 'All skills are up to date.',
        }));
        const afterUpdate = readInstalledSourceSkills(target, catalogResources, { catalog });
        assert.equal(afterUpdate.length, 1);
        assert.equal(afterUpdate[0].resource.kind, 'skill');
        assert.equal(afterUpdate[0].removed, false);
        assert.ok(
          afterUpdate[0].installations.every(({ provenanceMatches, ref }) => provenanceMatches && ref === pinnedRef),
        );
        assert.deepEqual(
          afterUpdate[0].installations.map(({ path: relativePath }) => [
            relativePath,
            fs.readFileSync(path.join(target, relativePath), 'utf8'),
          ]),
          installedFiles,
        );
      });
    }
  }
}
