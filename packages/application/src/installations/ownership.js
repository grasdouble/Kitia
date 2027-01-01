import { installationDestinations } from '@grasdouble/kitia-domain/installations';

const entryName = 'SKILL.md';

// The copies of a skill that a record holds, by the path of their entry.
function copyEntries(resource, files) {
  const entries = ['project', 'user'].flatMap((scope) =>
    installationDestinations(resource, scope).map(({ path }) => path),
  );
  return [...new Set(entries)].filter((entry) =>
    Object.keys(files).some((path) => path.startsWith(directoryOf(entry))),
  );
}

const directoryOf = (entry) => entry.slice(0, -entryName.length);

const inCopy = (entry) => (path) => path.startsWith(directoryOf(entry));

// The revision of a copy. The commit of a record can be the one of a copy that was added later: it only tells about a
// copy without a tree when no copy has one.
function installedRevision({ installed_skill_trees: trees = {}, source_ref: ref }, entry) {
  if (trees[entry]) return { tree: trees[entry], ref };
  return ref && !Object.keys(trees).length ? { ref } : undefined;
}

// What the catalog shipped to a copy, at the revision that was installed. Undefined when it cannot be told.
async function shippedFiles(record, entry, source) {
  const revision = installedRevision(record, entry);
  if (!source?.skillFiles || !revision) return undefined;
  try {
    return await source.skillFiles({
      ...revision,
      sourceRepository: record.source_repository,
      path: record.source_path,
    });
  } catch {
    return undefined;
  }
}

// The files that Kitia did not record were installed all the same: older versions left hidden ones out.
function ownedByCatalog(entry, shipped, recorded) {
  return Object.fromEntries(
    [...shipped].map(([path, file]) => {
      const installed = `${directoryOf(entry)}${path}`;
      return [installed, recorded[installed] ?? file];
    }),
  );
}

async function ownedCopy(entry, { resource, root, record }, { source, files }) {
  const paths = Object.keys(record.files).filter(inCopy(entry));
  const recorded = Object.fromEntries(paths.map((path) => [path, record.files[path]]));
  if (record.verified_skill_copies?.includes(entry)) return { files: recorded, unproven: [] };
  const shipped = await shippedFiles(record, entry, source);
  if (shipped) return { files: ownedByCatalog(entry, shipped, recorded), unproven: [] };
  const visible = files.ownedSkillFiles
    ? await files.ownedSkillFiles(root, resource.id, { files: recorded })
    : recorded;
  const isEntry = ([path]) => path === entry;
  return {
    files: Object.fromEntries(Object.entries(recorded).filter(isEntry)),
    unproven: Object.keys(visible).filter((path) => path !== entry),
  };
}

/**
 * A record with the files that the catalog shipped. Versions up to 5.3.1 recorded every file next to a skill when an
 * update was forced, also the user's own, and 5.3.2 left hidden ones out; a copy written since is marked as verified.
 *
 * `unproven` are the visible ones of the others for which nothing tells: they are treated as files of the user.
 */
export async function ownedRecord({ resource, root, record }, ports) {
  if (!record || resource.kind !== 'skill') return { record, unproven: [] };
  const copies = [];
  for (const entry of copyEntries(resource, record.files))
    copies.push(await ownedCopy(entry, { resource, root, record }, ports));
  const files = Object.assign({}, ...copies.map((copy) => copy.files));
  const unproven = copies.flatMap((copy) => copy.unproven);
  return { record: { ...record, files }, unproven };
}

/** The entries of the copies whose files are all known to be the catalog's: the ones just written, and earlier ones. */
export function verifiedCopies(kind, paths, replacements, previous) {
  if (kind !== 'skill') return {};
  const verified = Object.keys(paths).filter(
    (path) =>
      /^[^/]+\/skills\/[^/]+\/SKILL\.md$/.test(path) &&
      (Object.hasOwn(replacements, path) || previous.verified_skill_copies?.includes(path)),
  );
  return verified.length ? { verified_skill_copies: verified.sort() } : {};
}
