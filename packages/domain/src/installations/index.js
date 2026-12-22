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

export function standaloneInstallPaths(resource, files) {
  if (!['skill', 'agent', 'instruction'].includes(resource.kind) || !safeResourceSegment(resource.id)) {
    throw new Error('Invalid standalone resource identity.');
  }
  const base = `.agents/${resource.kind}s/${resource.id}`;
  const selected =
    resource.kind === 'skill' ? files : files.filter(({ path }) => path === `${resource.path}/${resource.entry}`);
  if (!selected.length) throw new Error('Catalog resource has no installable entry.');
  return selected.map(({ path }) => {
    const prefix = `${resource.path}/`;
    if (!path.startsWith(prefix) || !safeResourceSegment(path.slice(prefix.length))) {
      throw new Error(`Invalid catalog source path: ${path}`);
    }
    return [path, `${base}/${path.slice(prefix.length)}`];
  });
}
