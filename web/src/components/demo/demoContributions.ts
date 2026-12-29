import { prepareContributionProposal, submitContributionProposal } from '@grasdouble/kitia-application/contributions';

import { commits } from './demoData.ts';

const context = 3;

/** The change of a text as a patch: the lines between the first and the last that differ. */
function patchOf(path: string, before: string, after: string) {
  const [old, next] = [before, after].map((text) => text.split('\n'));
  let start = 0;
  while (start < old.length && old[start] === next[start]) start += 1;
  let end = 0;
  while (end < Math.min(old.length, next.length) - start && old.at(-1 - end) === next.at(-1 - end)) end += 1;
  const marked = (sign: string, lines: string[]) => lines.map((line) => sign + line);
  return [
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ line ${start + 1} @@`,
    ...marked(' ', old.slice(Math.max(0, start - context), start)),
    ...marked('-', old.slice(start, old.length - end)),
    ...marked('+', next.slice(start, next.length - end)),
    ...marked(' ', old.slice(old.length - end, old.length - end + context)),
  ].join('\n');
}

interface Change {
  path: string;
  before?: string;
  after: string;
}

function pluginChanges({ packagePath, pluginName, mode, sourceDirectory }: any): Change[] {
  const text = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
  const entry = { name: pluginName, source: `./${packagePath}`, version: '1.0.0' };
  const description = `Sample: the demo cannot read ${sourceDirectory}.`;
  return [
    {
      path: `${packagePath}/.claude-plugin/plugin.json`,
      after: text({ name: pluginName, description, version: '1.0.0' }),
    },
    {
      path: '.claude-plugin/marketplace.json',
      before: text({ plugins: mode === 'add' ? [] : [{ ...entry, version: '0.9.0' }] }),
      after: text({ plugins: [entry] }),
    },
  ];
}

// The package that a plugin proposal is about, which Kitia reads from its directory and its marketplace.
function pluginRequest(request: any) {
  const pluginName = request.pluginName ?? request.destination.split('/').at(-1);
  const packagePath = request.destination ?? `plugins/${pluginName}`;
  return { ...request, pluginName, packagePath, plugin: { name: pluginName, packagePath, verified: true } };
}

interface Workspace {
  catalogs(): Promise<{ name: string; url: string }[]>;
  /** The address of a marketplace that a client has registered. */
  marketplace(request: any): Promise<string>;
  /** The copies of a resource in a scope that differ from its catalog, or that no catalog has. */
  copies(request: any): Promise<string[]>;
  /** The files of one copy, with what its catalog has for them. */
  changes(request: any): Promise<Change[]>;
  sourcePath(request: any): Promise<string | undefined>;
}

/** What the contribution screens ask, answered from the memory of the page. Nothing is ever sent. */
export function createDemoContributions(workspace: Workspace) {
  const changesOf = (request: any) => (request.kind === 'plugin' ? pluginChanges(request) : workspace.changes(request));
  const included = async (request: any) => {
    const changes = await changesOf(request);
    return changes.filter(({ path }) => !request.exclude?.some((left: string) => path.endsWith(`/${left}`)));
  };
  const ports = {
    async inspect(request: any) {
      const url =
        request.kind === 'plugin'
          ? await workspace.marketplace(request)
          : (await workspace.catalogs()).find(({ name }) => name === request.catalog)!.url;
      const files = await included(request);
      if (!files.length) throw Object.assign(new Error('No local changes to contribute'), { code: 'no-local-changes' });
      return {
        repository: `${url}.git`,
        repositoryName: url.split('/').slice(-2).join('/'),
        repositoryPath:
          request.packagePath ??
          (request.mode === 'installed' ? request.destination : `${request.destination}/${request.id}`),
        baseBranch: 'main',
        base: commits[0].ref,
        visibility: 'public',
        plannedFork: false,
        files: files.map(({ path, before, after }) => ({
          path,
          change: before === undefined ? 'add' : 'modify',
          text: after,
          size: new TextEncoder().encode(after).length,
          digest: 'not computed in the demo',
        })),
        findings: [],
      };
    },
    publish: async () => ({ url: 'Demo only: no pull request was created, and nothing was sent.' }),
  };
  return {
    async options(request: any) {
      const catalogs = await workspace.catalogs();
      const offered = request.catalog ? catalogs.filter(({ name }) => name === request.catalog) : catalogs;
      return {
        catalogs: offered.map(({ name, url }) => ({ name, repository: url })),
        copies: await workspace.copies(request),
        sourcePath: await workspace.sourcePath(request),
      };
    },
    directories: async (_catalog: string, kind: string) => [`${kind}s`],
    review(request: any, options?: object) {
      const selected =
        request.kind === 'plugin'
          ? pluginRequest(request)
          : { ...request, installation: { verified: true, changed: true } };
      return prepareContributionProposal(selected, ports, options);
    },
    async describe({ request }: any) {
      const changes = (await included(request)).filter(({ before }) => before !== undefined);
      return {
        patches: new Map(changes.map(({ path, before, after }) => [path, patchOf(path, before!, after)])),
        excluded: [],
      };
    },
    submit: (proposal: object, confirmed: boolean) => submitContributionProposal(proposal, ports, { confirmed }),
  };
}
