import { isMap, parseDocument } from 'yaml';

const isDelimiter = (line) => line.trim() === '---';

/** The YAML header of a Markdown file, and the text around it. Nothing without a header. */
export function splitFrontmatter(text, path) {
  const lines = text.split('\n');
  if (!isDelimiter(lines[0])) return undefined;
  const end = lines.findIndex((line, index) => index > 0 && isDelimiter(line));
  if (end < 0) throw new Error(`Unclosed YAML frontmatter in ${path}`);
  return {
    yaml: lines
      .slice(1, end)
      .map((line) => line.replace(/\r$/, ''))
      .join('\n'),
    header: `${lines.slice(0, end + 1).join('\n')}\n`,
    body: lines.slice(end + 1).join('\n'),
  };
}

export function parseFrontmatter(yaml, path) {
  const document = parseDocument(yaml);
  if (document.errors.length || document.warnings.length || (document.contents && !isMap(document.contents))) {
    throw new Error(`Invalid YAML frontmatter in ${path}`);
  }
  return document.contents ? document.toJS({ maxAliasCount: 20, mapAsMap: true }) : new Map();
}

const looseHeader = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const recoveredKeys = ['name', 'description', 'license'];

function looseValue(header, key) {
  const match = new RegExp(`^${key}:\\s*(.*)$`, 'm').exec(header);
  return match && [key, match[1].trim().replace(/^(['"])(.*)\1$/, '$2')];
}

// A header without a name and a description is refused for its first `reason`.
function recoverFrontmatter(text, reason) {
  const [, header = ''] = looseHeader.exec(text) ?? [];
  const values = new Map(recoveredKeys.map((key) => looseValue(header, key)).filter(Boolean));
  if (values.has('name') && values.has('description')) return values;
  throw reason;
}

function strictFrontmatter(text, path) {
  const parts = splitFrontmatter(text, path);
  return parts ? parseFrontmatter(parts.yaml, path) : new Map();
}

/**
 * The frontmatter of a skill or an agent. Many are written with text that is not strict YAML, such as
 * `description: Use when: it breaks`: their name, description and license are then read line by line. One without a
 * name and a description is refused.
 */
export function readFrontmatter(text, path) {
  try {
    return strictFrontmatter(text, path);
  } catch (error) {
    return recoverFrontmatter(text, error);
  }
}
