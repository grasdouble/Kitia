import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from '@typescript-eslint/typescript-estree';

const root = fileURLToPath(new URL('../', import.meta.url));
const supported = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts']);
const branching = new Set([
  'IfStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
  'CatchClause',
  'ConditionalExpression',
]);
const nestingNodes = new Set([
  'IfStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
  'SwitchStatement',
  'TryStatement',
  'CatchClause',
]);
const functions = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

async function sources(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') result.push(...(await sources(path)));
    } else if (supported.has(extname(path))) result.push(path);
  }
  return result;
}

function children(node) {
  const result = [];
  for (const [key, value] of Object.entries(node)) {
    if (['parent', 'loc', 'range', 'tokens', 'comments'].includes(key)) continue;
    if (Array.isArray(value)) result.push(...value.filter((item) => item && typeof item.type === 'string'));
    else if (value && typeof value.type === 'string') result.push(value);
  }
  return result;
}

export function functionMetrics(ast) {
  const violations = [];
  function inspectFunction(node) {
    let complexity = 1;
    let maxDepth = 0;
    function measure(current, depth = 0) {
      if (current !== node && functions.has(current.type)) return;
      if (branching.has(current.type) || (current.type === 'SwitchCase' && current.test)) complexity += 1;
      if (current.type === 'LogicalExpression') complexity += 1;
      const next = depth + (nestingNodes.has(current.type) ? 1 : 0);
      maxDepth = Math.max(maxDepth, next);
      for (const child of children(current)) measure(child, next);
    }
    measure(node);
    const line = node.loc?.start.line ?? 0;
    if (complexity > 8) violations.push(`line ${line}: cyclomatic complexity ${complexity} exceeds 8`);
    if (maxDepth > 2) violations.push(`line ${line}: nesting depth ${maxDepth} exceeds 2`);
  }
  function visit(node) {
    if (functions.has(node.type)) inspectFunction(node);
    for (const child of children(node)) visit(child);
  }
  visit(ast);
  return violations;
}

export async function checkComplexity(base = join(root, 'packages')) {
  const violations = [];
  for (const packageName of ['domain', 'application', 'node-adapters', 'react-ui', 'cli', 'tui', 'web']) {
    const directory = join(base, packageName, 'src');
    let files;
    try {
      files = await sources(directory);
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    for (const path of files) {
      const ast = parse(await readFile(path, 'utf8'), { loc: true, jsx: true });
      violations.push(...functionMetrics(ast).map((message) => `${relative(base, path)}: ${message}`));
    }
  }
  return violations;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const violations = await checkComplexity();
  if (violations.length) {
    console.error(violations.join('\n'));
    process.exitCode = 1;
  } else console.log('Package function complexity and nesting passed.');
}
