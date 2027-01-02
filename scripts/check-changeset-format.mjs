import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function readPrivatePackages(root) {
  const workspace = fs.readFileSync(path.join(root, 'pnpm-workspace.yaml'), 'utf8');
  const [, entries] = workspace.match(/^packages:[ \t]*\r?\n((?:[ \t]*- .*(?:\r?\n|$))+)/m);
  const directories = [...entries.matchAll(/- *["']?([^"'\s]+)/g)].map(([, directory]) => directory);
  const manifests = fs.globSync(['package.json', ...directories.map((directory) => `${directory}/package.json`)], {
    cwd: root,
  });
  return new Set(
    manifests
      .map((manifest) => JSON.parse(fs.readFileSync(path.join(root, manifest), 'utf8')))
      .filter((manifest) => manifest.private)
      .map(({ name }) => name),
  );
}

function namedPackages(frontmatter) {
  return [...frontmatter.matchAll(/(?:^|[{,])\s*(?:"([^"]+)"|'([^']+)'|([^\s:#'"{},]+))\s*:/gm)].map(
    ([, double, single, plain]) => double ?? single ?? plain,
  );
}

export function validateChangesetContent(content, filename = '<changeset>', privatePackages = new Set()) {
  const match = content.match(/^---\r?\n((?:[\s\S]*?\r?\n)?)---[ \t]*(?:\r?\n|$)([\s\S]*)$/);
  if (!match) return [`${filename}: expected YAML frontmatter delimited by --- lines`];
  const frontmatter = match[1].trim();
  if (!frontmatter || frontmatter === '{}') return [];

  // `changeset version` never consumes a Changeset that names only private packages, and fails on a
  // mix of public and private ones. Either way, the release workflow stops publishing.
  const errors = namedPackages(frontmatter)
    .filter((name) => privatePackages.has(name))
    .map(
      (name) =>
        `${filename}: ${name} is private, and a Changeset that names a private package blocks the release. Name only published packages; if none changes, use an empty Changeset (pnpm exec changeset add --empty)`,
    );

  const body = match[2].replace(/^\r?\n/, '').replace(/\r?\n$/, '');
  if (!body.trim()) {
    return [...errors, `${filename}: add a short description and grouped details to this package Changeset`];
  }

  const lines = body.split(/\r?\n/);
  if (!lines[0] || lines[0].trim() !== lines[0] || /^\s+-\s/.test(lines[0])) {
    errors.push(`${filename}: first body line must be a short, unindented description`);
  }
  if (lines.length < 2) {
    errors.push(`${filename}: add grouped details after the description`);
  }

  const groups = [];
  let currentGroup = null;
  let currentGroupDetails = 0;
  for (const [index, line] of lines.slice(1).entries()) {
    const group = line.match(/^  - \*\*(User-Facing|Technical)\*\*$/);
    if (group) {
      if (currentGroup && currentGroupDetails === 0) {
        errors.push(`${filename}:${index + 1}: ${currentGroup} group must contain at least one detail`);
      }
      const label = group[1];
      if (groups.includes(label)) {
        errors.push(`${filename}:${index + 1}: ${label} group must appear only once`);
      }
      if (label === 'User-Facing' && groups.includes('Technical')) {
        errors.push(`${filename}:${index + 1}: User-Facing group must come before Technical`);
      }
      groups.push(label);
      currentGroup = label;
      currentGroupDetails = 0;
      continue;
    }

    if (/^    - \S(?:.*\S)?$/.test(line)) {
      if (!currentGroup) {
        errors.push(`${filename}:${index + 1}: detail must be inside a User-Facing or Technical group`);
      } else {
        currentGroupDetails += 1;
      }
      continue;
    }

    errors.push(`${filename}:${index + 1}: expected a group label or an indented detail bullet`);
  }

  if (currentGroup && currentGroupDetails === 0) {
    errors.push(`${filename}: ${currentGroup} group must contain at least one detail`);
  }
  if (groups.length === 0) {
    errors.push(`${filename}: add a User-Facing or Technical group`);
  }
  return errors;
}

export function validateChangesetDirectory(directory, root = path.dirname(directory)) {
  const privatePackages = readPrivatePackages(root);
  const files = fs
    .readdirSync(directory)
    .filter((filename) => filename.endsWith('.md') && filename !== 'README.md')
    .sort();
  return files.flatMap((filename) =>
    validateChangesetContent(fs.readFileSync(path.join(directory, filename), 'utf8'), filename, privatePackages),
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const changesetDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.changeset');
  const errors = validateChangesetDirectory(changesetDirectory);
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('Changeset descriptions follow the repository format.');
  }
}
