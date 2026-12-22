import { isMap, parseDocument } from 'yaml';

const scopeKeys = ['apply_to', 'applyTo', 'paths'];

function decodeInstruction(contents, path) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(contents);
  } catch {
    throw new Error(`Source instruction is not valid UTF-8: ${path}`);
  }
}

function parseValues(yaml, path) {
  const document = parseDocument(yaml);
  if (document.errors.length || document.warnings.length || (document.contents && !isMap(document.contents))) {
    throw new Error(`Invalid YAML frontmatter in ${path}`);
  }
  return document.contents ? document.toJS({ maxAliasCount: 20, mapAsMap: true }) : new Map();
}

function instructionParts(text, path) {
  const lines = text.split('\n');
  if (lines[0].trim() !== '---') return { body: text, scope: '**' };
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  if (end < 0) throw new Error(`Unclosed YAML frontmatter in ${path}`);
  const yaml = lines
    .slice(1, end)
    .map((line) => line.replace(/\r$/, ''))
    .join('\n');
  const values = parseValues(yaml, path);
  const key = scopeKeys.find((name) => values.has(name));
  return { body: lines.slice(end + 1).join('\n'), scope: key === undefined ? '**' : values.get(key) };
}

export function prepareInstruction(contents, path) {
  const { body, scope } = instructionParts(decodeInstruction(contents, path), path);
  const applyTo = typeof scope === 'string' ? [scope] : scope;
  if (!Array.isArray(applyTo) || !applyTo.length || applyTo.some((item) => typeof item !== 'string' || !item.trim())) {
    throw new Error(`${path} must define a non-empty apply_to, applyTo, or paths frontmatter value`);
  }
  return {
    applyTo,
    render(target) {
      const isClaude = target.startsWith('.claude/rules/');
      const field = isClaude ? 'paths' : 'applyTo';
      const value = isClaude ? applyTo : applyTo.join(', ');
      return Buffer.from(`---\n${field}: ${JSON.stringify(value)}\n---\n\n${body}`);
    },
  };
}
