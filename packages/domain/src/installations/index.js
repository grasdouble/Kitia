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

/** Whether an identifier can be installed and recorded. The inventory of every version of Kitia has the same rule. */
export function isResourceId(id) {
  return typeof id === 'string' && id.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id);
}

// Joins the names that only differ by their case, their Unicode form, characters that are not shown, or the dots and
// spaces at their end. Disks join fewer of them, so a pair that no disk joins costs a check and nothing else.
function looseName(path) {
  return (
    path
      .normalize('NFKD')
      // First: only the small form of `ẞ` has `SS` as its capitals.
      .toLowerCase()
      .toUpperCase()
      .toLowerCase()
      // HFS+ still pairs the oldest Georgian capitals with the letters that have others since.
      .replace(/[\u2d00-\u2d25]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) - 0x2d00 + 0x10d0))
      .normalize('NFKD')
      .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
      .replace(/[. ]+(?=\/|$)/g, '')
  );
}

function parentsOf(path) {
  const parts = path.split('/');
  return parts.slice(1).map((_part, index) => parts.slice(0, index + 1).join('/'));
}

/**
 * The paths that some disk could give the same place as another one: the same file, or a file in the place of a
 * directory. Only the disk can tell whether it does. Directories that merge lose no file, so they do not count.
 */
export function possiblySharedPaths(paths) {
  const files = Map.groupBy(paths, looseName);
  const inPlaceOf = (name) => parentsOf(name).flatMap((parent) => files.get(parent) ?? []);
  const groups = [...files].map(([name, same]) => [...same, ...inPlaceOf(name)]);
  const shared = new Set(groups.filter(({ length }) => length > 1).flat());
  return paths.filter((path) => shared.has(path));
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
    },
    agent: {
      copilot: `${copilot}/agents/${id}.agent.md`,
      claude: `.claude/agents/${id}.md`,
    },
    instruction: {
      copilot: `.github/instructions/${id}.instructions.md`,
      claude: `.claude/rules/${id}.md`,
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
  return Object.entries(destinationBases(resource, scope)).map(([id, base]) => ({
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
  if (!['skill', 'agent', 'instruction'].includes(resource.kind)) throw new Error('Invalid standalone resource kind.');
  if (!isResourceId(resource.id))
    throw new Error(
      `Unsupported resource identifier: ${resource.id}. Kitia installs those of at most 64 lower-case letters, digits, and single dashes.`,
    );
}

function sourcePrefix(resource) {
  return resource.path === '.' ? '' : `${resource.path}/`;
}

function selectedInstallFiles(resource, files) {
  const entry = `${sourcePrefix(resource)}${resource.entry}`;
  const [entryFile] = files.filter(({ path }) => path === entry);
  if (!entryFile) throw new Error(`Catalog resource has no installable entry: ${entry}. Refresh its catalog.`);
  return resource.kind === 'skill' ? files : [entryFile];
}

function selectedBases(resource, scope) {
  const destinations = resource.destinations ?? Object.keys(destinationBases(resource, scope)).slice(0, 1);
  if (!Array.isArray(destinations) || destinations.length === 0 || new Set(destinations).size !== destinations.length) {
    throw new Error('Invalid standalone installation destinations.');
  }
  return destinations.map((destination) => destinationBase(resource, destination, scope));
}

function installTargetPath(resource, base, path) {
  const prefix = sourcePrefix(resource);
  if (!path.startsWith(prefix) || !safeResourceSegment(path.slice(prefix.length))) {
    throw new Error(`Invalid catalog source path: ${path}`);
  }
  return resource.kind === 'skill' ? `${base}/${path.slice(prefix.length)}` : base;
}

export function standaloneInstallPaths(resource, files, scope = 'project') {
  assertStandaloneResource(resource);
  const selected = selectedInstallFiles(resource, files);
  const bases = selectedBases(resource, scope);
  return selected.flatMap(({ path }) => bases.map((base) => [path, installTargetPath(resource, base, path)]));
}
