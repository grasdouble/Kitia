import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { repositories, testingSkill } from '../../src/components/demo/demoData.ts';

// A home and a project with the samples of the demo, as Kitia itself leaves them on a disk.

const digest = (algorithm, text) => createHash(algorithm).update(text).digest('hex');
const [ref, tree, olderTree] = ['showcase', 'tree', 'older tree'].map((text) => digest('sha1', text));
const catalogs = [
  ['Toolkit', 'grasdouble/demo-toolkit'],
  ['Team', 'grasdouble/demo-team'],
];

const write = async (path, contents) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, typeof contents === 'string' ? contents : `${JSON.stringify(contents, null, 2)}\n`);
};

const indexOf = (name, repository) => ({
  catalog_version: 1,
  catalog_name: name,
  source_repository: repository,
  source_ref: ref,
  resources: repositories[repository].resources.map(({ kind, id, description, license, path }) => ({
    kind,
    id,
    description,
    license_status: license,
    source_path: path,
    ...(kind === 'skill' && { source_tree: tree }),
  })),
});

// Writes the copies of a resource in a root, and returns their record in its lock.
async function install(root, repository, id, destinations, installedTree = tree) {
  const { kind, path, revisions } = repositories[repository].resources.find((resource) => resource.id === id);
  const files = {};
  for (const destination of destinations) {
    for (const [source, contents] of Object.entries(revisions[0])) {
      const target = kind === 'skill' ? `${destination}/${id}${source.slice(path.length)}` : destination;
      await write(join(root, target), contents);
      files[target] = { sha256: digest('sha256', contents), executable: false };
    }
  }
  const entries = Object.keys(files).filter((file) => file.endsWith('/SKILL.md'));
  const trees = Object.fromEntries(entries.map((file) => [file, installedTree]));
  return {
    [id]: {
      source_repository: repository,
      source_path: path,
      source_ref: ref,
      ...(kind === 'skill' && { installed_skill_trees: trees }),
      files,
    },
  };
}

const writeLock = (root, sources) =>
  write(join(root, '.agents/kitia-lock.json'), { lock_version: 1, catalog: 'grasdouble/Kitia', sources });

export async function seedShowcase(directory) {
  const [home, project, config] = ['home', 'project', 'config'].map((name) => join(directory, name));
  await write(join(config, 'onboarding-complete'), '1\n');
  await write(join(config, 'catalogSources.json'), {
    catalog_version: 1,
    sources: catalogs.map(([name, repository]) => ({ name, repository: `https://github.com/${repository}` })),
  });
  for (const [name, repository] of catalogs)
    await write(join(config, 'source-catalogs', `${name}.json`), indexOf(name, repository));

  const [[toolkit, tools], [team, shared]] = catalogs;
  await writeLock(home, {
    [toolkit]: {
      skills: {
        ...(await install(home, tools, 'code-review', ['.agents/skills', '.claude/skills'], olderTree)),
        ...(await install(home, tools, 'testing', ['.agents/skills'])),
      },
    },
    [team]: { agents: await install(home, shared, 'planner', ['.claude/agents/planner.md']) },
  });
  await writeLock(project, {
    [toolkit]: {
      instructions: await install(project, tools, 'typescript', ['.github/instructions/typescript.instructions.md']),
    },
  });
  await write(join(home, '.agents/skills/local-testing/SKILL.md'), testingSkill.replace('testing', 'local-testing'));
  return { home, project, config };
}
