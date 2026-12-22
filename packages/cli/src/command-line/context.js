import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';

import { createCatalogWorkspace } from '@grasdouble/kitia-node-adapters/catalog-management';
import { createSourceInspection } from '@grasdouble/kitia-node-adapters/source-inspection';

import { terminalLine } from '../source-inspection/installed.js';

function confirmFromTerminal(stdin, stdout) {
  return async (question) => {
    if (!stdin.isTTY || !stdout.isTTY) throw new Error('Confirmation requires an interactive terminal');
    const prompt = createInterface({ input: stdin, output: stdout });
    try {
      return /^y(?:es)?$/i.test((await prompt.question(`${question} [y/N] `)).trim());
    } finally {
      prompt.close();
    }
  };
}

function chooseFromTerminal(stdin, stdout) {
  return async (resources) => {
    const prompt = createInterface({ input: stdin, output: stdout });
    try {
      for (const [index, { kind, id, catalog }] of resources.entries()) {
        stdout.write(`${index + 1}. ${terminalLine(kind)}:${terminalLine(id)} [${terminalLine(catalog)}]\n`);
      }
      const answer = (await prompt.question('Select a resource (Enter to cancel): ')).trim();
      if (!answer) return null;
      if (!/^\d+$/.test(answer) || !resources[Number(answer) - 1]) throw new Error('Invalid resource selection');
      return resources[Number(answer) - 1];
    } finally {
      prompt.close();
    }
  };
}

function configuredSource(catalogDefinitions, resource) {
  return catalogDefinitions.then((definitions) => {
    const definition = definitions.find(({ name }) => name.toUpperCase() === resource.catalog.toUpperCase());
    if (!definition) throw new Error(`Unknown source catalog: ${resource.catalog}`);
    return definition;
  });
}

function sourceForResource(repositories, resource) {
  let definition;
  const getDefinition = () => (definition ??= configuredSource(repositories.definitions(), resource));
  let port;
  async function getPort() {
    if (resource.url || resource.gitSubdir) return (port ??= createSourceInspection({}));
    return (port ??= getDefinition().then(async (configured) => {
      const repositoryRoot = await repositories.open(configured, resource.ref ?? resource.sourceRef);
      return createSourceInspection({ repositoryRoot });
    }));
  }
  return {
    async inspect(input, ref) {
      if (!resource.url && !resource.gitSubdir && /^[\da-f]{40,64}$/i.test(ref ?? '') && ref !== resource.ref) {
        await repositories.open(await getDefinition(), ref);
      }
      return (await getPort()).inspect(input, ref);
    },
    async list(...args) {
      return (await getPort()).list(...args);
    },
    async listStandalone(...args) {
      return (await getPort()).listStandalone(...args);
    },
    async listPluginRevisions(...args) {
      return (await getPort()).listPluginRevisions(...args);
    },
    async latest() {
      return repositories.latest(await getDefinition());
    },
  };
}

function oncePerKey(pending, key, read) {
  if (!pending.has(key)) pending.set(key, read());
  return pending.get(key);
}

function repositoriesForCommand({ catalogDefinitions, readCatalogRepository }) {
  let definitions;
  const opened = new Map();
  const latest = new Map();
  return {
    definitions: () => (definitions ??= catalogDefinitions.list()),
    open: (definition, ref) =>
      oncePerKey(opened, `${definition.id}:${ref ?? ''}`, () => readCatalogRepository.open(definition, ref)),
    latest: (definition) => oncePerKey(latest, definition.id, () => readCatalogRepository.latest(definition)),
  };
}

export function createCommandContext({
  cwd = process.cwd(),
  home = homedir(),
  env = process.env,
  configDir = env.KITIA_CONFIG_DIR ?? resolve(home, '.config', 'kitia'),
  stdout = process.stdout,
  stderr = process.stderr,
  stdin = process.stdin,
  entryPath = process.argv[1],
  launchDashboard,
  launchWeb,
} = {}) {
  const configurationRoot = resolve(cwd, configDir);
  const workspace = createCatalogWorkspace(configurationRoot);
  const repositories = repositoriesForCommand(workspace);
  return {
    ...workspace,
    cwd,
    home,
    env,
    configDir: configurationRoot,
    stdout,
    stderr,
    stdin,
    entryPath,
    launchDashboard,
    launchWeb,
    confirm: confirmFromTerminal(stdin, stdout),
    chooseResource: stdin.isTTY && stdout.isTTY ? chooseFromTerminal(stdin, stdout) : undefined,
    sourceFor: (resource) => sourceForResource(repositories, resource),
  };
}
