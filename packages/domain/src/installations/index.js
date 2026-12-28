const standaloneScopes = {
  skill: ['project', 'user'],
  agent: ['project', 'user'],
  instruction: ['project'],
};

const nativeScopes = {
  claude: ['project', 'user', 'local'],
  copilot: ['project', 'user'],
  omp: ['project', 'user'],
};

function unsupported(message) {
  throw new Error(`Unsupported installation target: ${message}`);
}

/** A refusal to replace or remove files whose content or origin is not the tracked one. */
export function localConflict(message, details) {
  return Object.assign(new Error(message), { code: 'LOCAL_CONFLICT', ...details });
}

export function validateInstallationTarget({ kind, scope, client }) {
  if (kind === 'plugin') {
    if (!nativeScopes[client]?.includes(scope)) unsupported(`${client} plugin scope ${scope}`);
    return { kind, client, scope };
  }
  if (!standaloneScopes[kind]?.includes(scope)) {
    if (kind === 'instruction' && scope === 'user') unsupported('instruction is Project-only');
    unsupported(`${kind} scope ${scope}`);
  }
  return { kind, scope };
}

function safeResourceSegment(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    !value.startsWith('/') &&
    !value.split('/').some((part) => part === '' || part === '.' || part === '..')
  );
}

function destinationBases({ kind, id }, scope) {
  const copilot = scope === 'user' ? '.copilot' : '.github';
  return {
    skill: {
      standard: `.agents/skills/${id}`,
      copilot: `${copilot}/skills/${id}`,
      claude: `.claude/skills/${id}`,
      mistral: `.vibe/skills/${id}`,
      legacy: `.agents/skills/${id}`,
    },
    agent: {
      copilot: `${copilot}/agents/${id}.agent.md`,
      claude: `.claude/agents/${id}.md`,
      legacy: `.agents/agents/${id}`,
    },
    instruction: {
      copilot: `.github/instructions/${id}.instructions.md`,
      claude: `.claude/rules/${id}.md`,
      legacy: `.agents/instructions/${id}`,
    },
  }[kind];
}

const destinationLabels = {
  standard: 'Standard',
  copilot: 'GitHub Copilot',
  claude: 'Claude Code',
  mistral: 'Mistral Vibe',
};

/** The places a resource can be installed to in a scope: `{ id, label, directory, path }`, with the path of its entry. */
export function installationDestinations(resource, scope) {
  return Object.entries(destinationBases(resource, scope))
    .filter(([id]) => id !== 'legacy')
    .map(([id, base]) => ({
      id,
      label: destinationLabels[id],
      directory: base.slice(0, base.lastIndexOf(`/${resource.id}`)),
      path: resource.kind === 'skill' ? `${base}/SKILL.md` : base,
    }));
}

function destinationBase(resource, destination, scope) {
  const { kind } = resource;
  const options = destinationBases(resource, scope);
  const base = options && Object.hasOwn(options, destination) ? options[destination] : undefined;
  if (!base) throw new Error(`Unsupported ${kind} installation destination: ${destination}`);
  return base;
}

function assertStandaloneResource(resource) {
  if (!['skill', 'agent', 'instruction'].includes(resource.kind) || !safeResourceSegment(resource.id)) {
    throw new Error('Invalid standalone resource identity.');
  }
}

function sourcePrefix(resource) {
  return resource.path === '.' ? '' : `${resource.path}/`;
}

function selectedInstallFiles(resource, files) {
  const entry = `${sourcePrefix(resource)}${resource.entry}`;
  return resource.kind === 'skill' ? files : files.filter(({ path }) => path === entry);
}

function selectedBases(resource, scope) {
  const destinations = resource.destinations ?? ['legacy'];
  if (!Array.isArray(destinations) || destinations.length === 0 || new Set(destinations).size !== destinations.length) {
    throw new Error('Invalid standalone installation destinations.');
  }
  return destinations.map((destination) => destinationBase(resource, destination, scope));
}

function destinationIsLegacy(resource, base) {
  return base === `.agents/${resource.kind}s/${resource.id}`;
}

function installTargetPath(resource, base, path) {
  const prefix = sourcePrefix(resource);
  if (!path.startsWith(prefix) || !safeResourceSegment(path.slice(prefix.length))) {
    throw new Error(`Invalid catalog source path: ${path}`);
  }
  const relative = path.slice(prefix.length);
  if (resource.kind !== 'skill' && !destinationIsLegacy(resource, base)) return base;
  return `${base}/${relative}`;
}

export function standaloneInstallPaths(resource, files, scope = 'project') {
  assertStandaloneResource(resource);
  const selected = selectedInstallFiles(resource, files);
  if (!selected.length) throw new Error('Catalog resource has no installable entry.');
  const bases = selectedBases(resource, scope);
  return selected.flatMap(({ path }) => bases.map((base) => [path, installTargetPath(resource, base, path)]));
}
