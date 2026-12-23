export const standaloneDestinations = {
  skill: ['standard', 'copilot', 'claude', 'mistral'],
  agent: ['copilot', 'claude'],
  instruction: ['copilot', 'claude'],
};

export function inferDestinations({ kind, id, paths = [] }) {
  const roots = {
    skill: [
      ['.agents/skills/', 'standard'],
      ['.github/skills/', 'copilot'],
      ['.copilot/skills/', 'copilot'],
      ['.claude/skills/', 'claude'],
      ['.vibe/skills/', 'mistral'],
    ].map(([root, name]) => [`${root}${id}/`, name]),
    agent: [
      [`.github/agents/${id}.agent.md`, 'copilot', true],
      [`.copilot/agents/${id}.agent.md`, 'copilot', true],
      [`.claude/agents/${id}.md`, 'claude', true],
      [`.agents/agents/${id}/`, 'legacy'],
    ],
    instruction: [
      [`.github/instructions/${id}.instructions.md`, 'copilot', true],
      [`.claude/rules/${id}.md`, 'claude', true],
      [`.agents/instructions/${id}/`, 'legacy'],
    ],
  }[kind];
  const destinations = new Set();
  for (const path of paths) {
    const match = roots.find(([target, , exact]) => (exact ? path === target : path.startsWith(target)));
    if (!match) throw new Error(`Unsupported managed destination: ${path}`);
    destinations.add(match[1]);
  }
  if (!destinations.size) throw new Error(`Installed resource has no destination paths: ${id}`);
  return [...destinations];
}

export function installedLockResource({ catalog, kind, id, sourceRepository, sourceRef, sourcePath }) {
  return { catalog, kind, id, sourceRepository, sourceRef, path: sourcePath };
}
