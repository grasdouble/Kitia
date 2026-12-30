import { isDeepStrictEqual } from 'node:util';

import { parseDocument } from 'yaml';

import { parseFrontmatter, splitFrontmatter } from '../catalogs/frontmatter.js';

const scopeKeys = ['apply_to', 'applyTo', 'paths'];

function decodeInstruction(contents, path) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(contents);
  } catch {
    throw new Error(`Source instruction is not valid UTF-8: ${path}`);
  }
}

function instructionParts(text, path) {
  const parts = splitFrontmatter(text, path);
  if (!parts) return { body: text, scope: '**', header: '', values: new Map() };
  const values = parseFrontmatter(parts.yaml, path);
  const key = scopeKeys.find((name) => values.has(name));
  return { ...parts, scope: key === undefined ? '**' : values.get(key), key, values };
}

function instructionScope(scope, path) {
  const applyTo = typeof scope === 'string' ? [scope] : scope;
  if (!Array.isArray(applyTo) || !applyTo.length || applyTo.some((item) => typeof item !== 'string' || !item.trim())) {
    throw new Error(`${path} must define a non-empty apply_to, applyTo, or paths frontmatter value`);
  }
  return applyTo;
}

export function prepareInstruction(contents, path) {
  const { body, scope, values } = instructionParts(decodeInstruction(contents, path), path);
  const applyTo = instructionScope(scope, path);
  return {
    applyTo,
    values,
    render(target) {
      const isClaude = target.startsWith('.claude/rules/');
      const field = isClaude ? 'paths' : 'applyTo';
      const value = isClaude ? applyTo : applyTo.join(', ');
      return Buffer.from(`---\n${field}: ${JSON.stringify(value)}\n---\n\n${body}`);
    },
  };
}

function parseNativeEdit(contents, field, path) {
  const edited = instructionParts(decodeInstruction(contents, path), path);
  if (edited.key !== field || edited.values.size !== 1) {
    throw new Error(`Keep the native ${field} field as the only frontmatter in ${path}.`);
  }
  return edited;
}

export function restoreInstructionSource(contents, source, path) {
  const original = instructionParts(decodeInstruction(source, path), path);
  const field = path.startsWith('.claude/rules/') ? 'paths' : 'applyTo';
  const edited = parseNativeEdit(contents, field, path);
  const scope = instructionScope(original.scope, path);
  const installed = field === 'paths' ? scope : scope.join(', ');
  const body = edited.body.replace(/^\r?\n/, '');
  if (isDeepStrictEqual(edited.scope, installed)) return Buffer.from(original.header + body);
  if (field === 'applyTo') throw new Error('Edit the Claude copy to propose an instruction scope change.');
  const document = parseDocument(original.yaml ?? '');
  document.set(original.key ?? 'apply_to', instructionScope(edited.scope, path));
  return Buffer.from(`---\n${document.toString()}---\n${body}`);
}
