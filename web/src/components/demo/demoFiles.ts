import type { SampleResource } from './demoData.ts';

type Contents = string | null;
type Expected = Record<string, Contents>;
interface Replacement {
  contents: { toString(): string };
}

/** The directories of the demo. The dashboard shows these names where it would show a real path. */
export const roots = { project: 'Demo project (only in this page)', user: 'Demo home (only in this page)' };

const frontmatter = /^---\napplyTo: (.+)\n---\n\n([\s\S]*)$/;

/** An instruction as the clients read it: each one has its own field for the files it applies to. */
export function prepareInstruction(source: { toString(): string }) {
  const [, scope, body] = frontmatter.exec(source.toString())!;
  const applyTo = [JSON.parse(scope) as string];
  return {
    applyTo,
    render(target: string) {
      const header = target.startsWith('.claude/')
        ? `paths: ${JSON.stringify(applyTo)}`
        : `applyTo: ${JSON.stringify(applyTo.join(', '))}`;
      return `---\n${header}\n---\n\n${body}`;
    },
  };
}

/** What a catalog index records to recognize an outdated copy. In the demo, a text is its own fingerprint. */
export function digests({ kind, path }: SampleResource, files: Record<string, string>) {
  if (kind === 'skill') return { source_tree: JSON.stringify(files) };
  if (kind === 'agent') return { destination_digests: { default: files[path] } };
  const { render } = prepareInstruction(files[path]);
  return { destination_digests: { applyTo: render('.github/'), paths: render('.claude/') } };
}

/** The file port of the installations, over the memory of the page: `disks` holds the files of each root by path. */
export function createDemoFiles() {
  const disks: Record<string, Map<string, string>> = Object.fromEntries(
    Object.values(roots).map((root) => [root, new Map()]),
  );
  const locks = new Map<string, string>();
  const read = (root: string, path: string) => disks[root].get(path) ?? null;
  const verify = (root: string, expected: Expected) => {
    const changed = Object.keys(expected).find((path) => read(root, path) !== expected[path]);
    if (changed) throw new Error(`Installed file changed since review: ${changed}`);
  };
  return {
    disks,
    prepareInstruction,
    async fingerprint(root: string, paths: string[]): Promise<Expected> {
      return Object.fromEntries(paths.map((path) => [path, read(root, path)]));
    },
    async replace(root: string, expected: Expected, replacements: Record<string, Replacement>) {
      verify(root, expected);
      const written = Object.entries(replacements).map(([path, { contents }]) => [path, contents.toString()] as const);
      for (const [path, contents] of written) disks[root].set(path, contents);
      return Object.fromEntries(written);
    },
    async remove(root: string, expected: Expected) {
      verify(root, expected);
      for (const path of Object.keys(expected)) disks[root].delete(path);
    },
    async readLock(root: string) {
      return JSON.parse(locks.get(root) ?? 'null');
    },
    async writeLock(root: string, lock: unknown) {
      locks.set(root, JSON.stringify(lock));
    },
  };
}

export type DemoFiles = ReturnType<typeof createDemoFiles>;

const kinds = { skills: 'skill', agents: 'agent', instructions: 'instruction' } as const;

function managedResource(disk: Map<string, string>, identity: object, record: any) {
  const paths = Object.keys(record.files).sort();
  const modified = paths.filter((path) => disk.get(path) !== record.files[path].sha256);
  return {
    ...identity,
    managed: true,
    status: modified.length ? 'attention' : 'current',
    paths,
    files: record.files,
    issues: modified.length ? [{ code: 'LOCAL_MODIFICATIONS', paths: modified }] : [],
    sourceRepository: record.source_repository,
    sourcePath: record.source_path,
    sourceRef: record.source_ref,
    installedSkillTrees: record.installed_skill_trees,
    checkedCatalogTrees: record.checked_catalog_trees,
  };
}

/** The inventory port: what the lock of a root records, then the skills that nothing there installed. */
export function createDemoInventory(files: DemoFiles) {
  return {
    async inspect({ root }: { root: string }) {
      const disk = files.disks[root];
      const sources: Record<string, Record<string, Record<string, any>>> = (await files.readLock(root))?.sources ?? {};
      const managed = Object.entries(sources).flatMap(([catalog, collections]) =>
        Object.entries(collections).flatMap(([collection, records]) =>
          Object.entries(records).map(([id, record]) =>
            managedResource(disk, { catalog, kind: kinds[collection as keyof typeof kinds], id }, record),
          ),
        ),
      );
      const tracked = new Set(managed.flatMap(({ paths }) => paths));
      const unmanaged = [...disk.keys()].flatMap((path) => {
        const id = /\/skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1];
        if (!id || tracked.has(path)) return [];
        return [{ catalog: '-', kind: 'skill', id, managed: false, status: 'unmanaged', paths: [path], issues: [] }];
      });
      return [...managed, ...unmanaged];
    },
  };
}
