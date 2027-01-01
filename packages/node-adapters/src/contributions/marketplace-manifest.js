import { isMap, isScalar, isSeq, parseDocument } from 'yaml';

// The marketplace manifest belongs to its owner: these edits change its text in place and keep its layout.

function pluginsOf({ path, text }) {
  const syntax = parseDocument(text, { schema: 'json', prettyErrors: false });
  const plugins = syntax.errors.length ? undefined : syntax.get('plugins', true);
  if (!isSeq(plugins) || !plugins.range)
    throw Object.assign(new Error(`Invalid or ambiguous JSON fields at ${path}.`), { code: 'unverified-marketplace' });
  return plugins;
}

function insert(text, position, added) {
  return `${text.slice(0, position)}${added}${text.slice(position)}`;
}

// Between the last entry and a new one: a line as the last one has, or the same line.
function separator(text, start) {
  const padding = text.slice(text.lastIndexOf('\n', start - 1) + 1, start);
  if (!/^[ \t]+$/.test(padding)) return ', ';
  return `,${text.includes('\r\n') ? '\r\n' : '\n'}${padding}`;
}

export function addMarketplaceEntry(descriptor, entry) {
  const { text } = descriptor;
  const plugins = pluginsOf(descriptor);
  const last = plugins.items.at(-1);
  if (!isMap(last)) return insert(text, plugins.range[0] + 1, JSON.stringify(entry));
  const [start, end] = last.range;
  return insert(text, end, `${separator(text, start)}${JSON.stringify(entry)}`);
}

// Only an entry that declares a version has it changed.
export function updateMarketplaceVersion(descriptor, position, version) {
  const entry = pluginsOf(descriptor).items[position];
  if (!entry.has('version')) return descriptor.text;
  const literal = entry.get('version', true);
  if (!version || !isScalar(literal) || typeof literal.value !== 'string')
    throw Object.assign(
      new Error('The marketplace entry declares a version. The edited package must declare a supported version too.'),
      { code: 'invalid-plugin-version' },
    );
  if (literal.value === version) return descriptor.text;
  const [start, end] = literal.range;
  return `${descriptor.text.slice(0, start)}${JSON.stringify(version)}${descriptor.text.slice(end)}`;
}
