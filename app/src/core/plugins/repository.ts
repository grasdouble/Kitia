const repositoryPattern = /^([a-z\d][a-z\d-]*\/[a-z\d_.-]+?)(?:\.git)?\/?$/i;

export function githubMarketplaceRepository(source: string): string | undefined {
  const taggedUrl = /^URL:\s+(.+)$/i.exec(source);
  const value = taggedUrl?.[1] ?? source.replace(/^GitHub:\s+/i, '');
  const url = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)(.+)$/i.exec(value);
  if (!url && (taggedUrl || /\.json$/i.test(value))) return undefined;
  const repository = repositoryPattern.exec(url?.[1] ?? value)?.[1];
  if (!repository || /\/\.{1,2}$/.test(repository)) return undefined;
  return repository;
}
