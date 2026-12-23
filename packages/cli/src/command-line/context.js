import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';

import {
  createCatalogSourceResolver,
  createCatalogWorkspace,
} from '@grasdouble/kitia-node-adapters/catalog-management';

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
    sourceFor: createCatalogSourceResolver(workspace),
  };
}
