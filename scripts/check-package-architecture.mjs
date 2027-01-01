import { readFile, readdir } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from '@typescript-eslint/typescript-estree';

const root = fileURLToPath(new URL('../', import.meta.url));
const packages = new Set(['domain', 'application', 'node-adapters', 'react-ui', 'cli', 'tui', 'web', 'kitia']);
const compositionEntrypoints = new Set([
  '@grasdouble/kitia-cli/command-line',
  '@grasdouble/kitia-tui/dashboard',
  '@grasdouble/kitia-local-web/server',
]);
const browserBoundaries = new Set(['domain', 'application', 'react-ui', 'web/client']);
const nodeBuiltins = new Set(builtinModules.map((name) => name.replace(/^node:/, '')));
const allowed = {
  application: new Set(['domain']),
  'node-adapters': new Set(['application', 'domain']),
  cli: new Set(['application', 'domain', 'node-adapters']),
  tui: new Set(['application', 'domain', 'node-adapters', 'react-ui']),
  'react-ui': new Set(),
  domain: new Set(),
};

function isRequireProperty(callee) {
  if (callee.computed) return sourceValue(callee.property) === 'require';
  return callee.property?.type === 'Identifier' && callee.property.name === 'require';
}

function isModuleRequire(callee) {
  return (
    callee?.type === 'MemberExpression' &&
    callee.object?.type === 'Identifier' &&
    callee.object.name === 'module' &&
    isRequireProperty(callee)
  );
}

function isCommonJsRequire(callee) {
  if (callee?.type === 'Identifier' && callee.name === 'require') return true;
  return isModuleRequire(callee);
}

function requiredModule(node) {
  if (node.arguments.length !== 1 || !isCommonJsRequire(node.callee)) return undefined;
  return node.arguments[0];
}

function moduleSpecifier(node) {
  if (
    node.type === 'ImportDeclaration' ||
    node.type === 'ExportNamedDeclaration' ||
    node.type === 'ExportAllDeclaration'
  ) {
    return node.source;
  }
  if (node.type === 'ImportExpression' || node.type === 'TSImportType') return node.source;
  if (node.type === 'TSImportEqualsDeclaration') return node.moduleReference?.expression;
  if (node.type === 'CallExpression') return requiredModule(node);
  return undefined;
}

function sourceValue(node) {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type !== 'TemplateLiteral' || node.expressions.length !== 0) return undefined;
  return node.quasis[0]?.value.cooked ?? node.quasis[0]?.value.raw;
}

function visitValue(value, values) {
  if (Array.isArray(value)) {
    for (const item of value) visitNode(item, values);
    return;
  }
  visitNode(value, values);
}

function visitNode(node, values) {
  if (!node || typeof node !== 'object') return;
  const specifier = sourceValue(moduleSpecifier(node));
  if (specifier !== undefined) values.push(specifier);
  for (const value of Object.values(node)) visitValue(value, values);
}

function importSpecifiers(program) {
  const values = [];
  visitNode(program, values);
  return values;
}

function namespaceMember(binding) {
  return binding?.namespace ? { source: binding.source, namespace: false } : undefined;
}

// The foreign binding a value merely forwards: an imported name, or a member of a namespace import.
function forwardedBinding(node, bindings) {
  if (node?.type === 'Identifier') return bindings.get(node.name);
  if (node?.type !== 'MemberExpression' || node.object.type !== 'Identifier') return undefined;
  return namespaceMember(bindings.get(node.object.name));
}

function variableDeclarations(statement) {
  const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
  return declaration?.type === 'VariableDeclaration' ? declaration.declarations : [];
}

function destructuredName(property) {
  const value = property.type === 'RestElement' ? property.argument : property.value;
  return value.type === 'AssignmentPattern' ? value.left.name : value.name;
}

// The names a declaration gives to foreign bindings, by plain alias or by destructuring a namespace.
function forwardedNames({ id, init }, bindings) {
  const binding = forwardedBinding(init, bindings);
  if (!binding) return [];
  if (id.type === 'Identifier') return [{ name: id.name, binding }];
  const member = namespaceMember(binding);
  if (!member || id.type !== 'ObjectPattern') return [];
  return id.properties
    .map(destructuredName)
    .filter(Boolean)
    .map((name) => ({ name, binding: member }));
}

// Module-level names that stand for another package's export, whether imported or aliased by a variable.
function foreignBindings(program, isForeign) {
  const bindings = new Map();
  for (const statement of program.body) {
    if (statement.type !== 'ImportDeclaration' || !isForeign(statement.source.value)) continue;
    for (const { type, local } of statement.specifiers) {
      bindings.set(local.name, { source: statement.source.value, namespace: type === 'ImportNamespaceSpecifier' });
    }
  }
  for (const declaration of program.body.flatMap(variableDeclarations)) {
    for (const { name, binding } of forwardedNames(declaration, bindings)) bindings.set(name, binding);
  }
  return bindings;
}

function exportedName(node) {
  return node.name ?? node.value;
}

// Every export of a statement, with the package it forwards from when it forwards one.
function statementExports(statement, bindings) {
  if (statement.type === 'ExportAllDeclaration') return [{ name: '*', source: statement.source.value }];
  if (statement.type === 'ExportDefaultDeclaration') {
    return [{ name: 'default', source: forwardedBinding(statement.declaration, bindings)?.source }];
  }
  if (statement.type !== 'ExportNamedDeclaration') return [];
  return [
    ...statement.specifiers.map(({ local, exported }) => ({
      name: exportedName(exported),
      source: statement.source ? statement.source.value : forwardedBinding(local, bindings)?.source,
    })),
    ...variableDeclarations(statement)
      .flatMap((declaration) => forwardedNames(declaration, bindings))
      .map(({ name, binding }) => ({ name, source: binding.source })),
  ];
}

function crossPackageReexports(program, isForeign) {
  const bindings = foreignBindings(program, isForeign);
  return program.body
    .flatMap((statement) => statementExports(statement, bindings))
    .filter(({ source }) => source && isForeign(source));
}

function packageTarget(specifier, file) {
  if (specifier === '@grasdouble/kitia' || specifier.startsWith('@grasdouble/kitia/')) return 'kitia';
  if (specifier.startsWith('@grasdouble/kitia-')) {
    const target = specifier.slice('@grasdouble/kitia-'.length).split('/')[0];
    if (target === 'local-web') return 'web';
    if (target === 'legacy') return 'app';
    if (target === 'web') return 'legacy-web';
    return target;
  }
  if (!specifier.startsWith('.')) return undefined;
  const targetParts = resolve(root, dirname(file), specifier).split(sep).join('/').split('/');
  const packagesIndex = targetParts.lastIndexOf('packages');
  if (packagesIndex >= 0) return targetParts[packagesIndex + 1];
  const legacyTarget = targetParts.find((part) => part === 'app' || part === 'web');
  return legacyTarget === 'web' ? 'legacy-web' : legacyTarget;
}

function webGraph(parts) {
  const packagesIndex = parts.lastIndexOf('packages');
  if (parts[packagesIndex + 1] !== 'web') return undefined;
  const directGraph = parts[packagesIndex + 2];
  if (directGraph === 'server' || directGraph === 'client') return directGraph;
  if (directGraph === 'src' && ['server', 'client'].includes(parts[packagesIndex + 3])) {
    return parts[packagesIndex + 3];
  }
  return undefined;
}

function isAllowedDependency(packageName, parts, target, specifier) {
  if (packageName === 'kitia') return compositionEntrypoints.has(specifier);
  if (packageName === 'web') {
    const graph = webGraph(parts);
    if (graph === 'server') return new Set(['application', 'domain', 'node-adapters']).has(target);
    if (graph === 'client') return target === 'react-ui';
    return false;
  }
  return allowed[packageName]?.has(target) ?? false;
}

function reexportViolations(program, file, packageName) {
  const isForeign = (specifier) => {
    const target = packageTarget(specifier, file);
    return target !== packageName && (specifier.startsWith('@grasdouble/') || packages.has(target));
  };
  return crossPackageReexports(program, isForeign).map(
    ({ name, source }) =>
      `${file}: re-export of '${name}' from '${source}' is forbidden; import it from the package that defines it`,
  );
}

export function violationsFor(source, file) {
  const normalized = file.replaceAll('\\', '/');
  const parts = normalized.split('/');
  const packageName = parts[0] === 'packages' ? parts[1] : undefined;
  if (!packageName || !packages.has(packageName)) return [];
  const inBrowserSafeGraph =
    !parts.includes('__tests__') &&
    (browserBoundaries.has(packageName) || (packageName === 'web' && webGraph(parts) === 'client'));
  const program = parse(source, { jsx: true, loc: false, range: false });
  const violations = parts.includes('__tests__') ? [] : reexportViolations(program, normalized, packageName);
  for (const specifier of importSpecifiers(program)) {
    const builtinName = specifier.startsWith('node:') ? specifier.slice(5) : specifier;
    if (nodeBuiltins.has(builtinName)) {
      if (inBrowserSafeGraph) violations.push(`${file}: Node built-in import '${specifier}' is forbidden`);
      continue;
    }
    const bareLegacy = ['app', 'web'].includes(specifier.split('/')[0]) ? specifier.split('/')[0] : undefined;
    const target = packageTarget(specifier, normalized) ?? bareLegacy;
    if (specifier.startsWith('.') && packages.has(target) && target !== packageName) {
      violations.push(`${file}: relative import across package boundaries '${specifier}' is forbidden`);
    }
    if (packageName === 'web' && specifier.startsWith('.') && target === 'web') {
      const resolved = resolve(root, dirname(normalized), specifier).split(sep).join('/');
      const targetGraph = webGraph(resolved.split('/'));
      const sourceGraph = webGraph(parts);
      if (targetGraph && targetGraph !== sourceGraph)
        violations.push(`${file}: web ${sourceGraph} cannot import the ${targetGraph} module graph`);
    }
    if (packageName === 'web' && target === 'web' && specifier.startsWith('@grasdouble/kitia-local-web')) {
      violations.push(`${file}: web package self-import cannot connect separate module graphs`);
    }
    if (target === 'app' || target === 'legacy-web') {
      violations.push(`${file}: legacy app/web import '${specifier}' is forbidden`);
    } else if (
      packages.has(target) &&
      target !== packageName &&
      !isAllowedDependency(packageName, parts, target, specifier)
    ) {
      violations.push(`${file}: dependency on '${target}' is forbidden`);
    }
    if (target === 'node-adapters' && inBrowserSafeGraph) {
      violations.push(`${file}: node-adapters import is forbidden`);
    }
  }
  return violations;
}

async function sourceFiles(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...(await sourceFiles(path)));
    else if (['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts'].includes(extname(path))) result.push(path);
  }
  return result;
}

export async function checkPackages(base = join(root, 'packages')) {
  const violations = [];
  for (const packageName of packages) {
    const manifestPath = join(base, packageName, 'package.json');
    try {
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      for (const section of ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies']) {
        for (const dependency of Object.keys(manifest[section] ?? {})) {
          const target = packageTarget(dependency, manifestPath);
          if (target === 'app' || target === 'legacy-web') {
            violations.push(`${manifestPath}: legacy app/web dependency '${dependency}' is forbidden`);
            continue;
          }
          const manifestAllowed =
            packageName === 'web'
              ? new Set(['application', 'domain', 'node-adapters', 'react-ui'])
              : allowed[packageName];
          if (packages.has(target) && target !== packageName && !manifestAllowed?.has(target)) {
            violations.push(`${manifestPath}: dependency on '${target}' is forbidden`);
          }
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const directory = join(base, packageName, 'src');
    let files;
    try {
      files = await sourceFiles(directory);
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    for (const path of files) {
      const file = `packages/${relative(base, path).replaceAll('\\', '/')}`;
      if (packageName === 'web' && !webGraph(file.split('/'))) {
        violations.push(`${file}: web source must belong to the separate server or client module graph`);
      }
      violations.push(...violationsFor(await readFile(path, 'utf8'), file));
    }
  }
  return violations;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const violations = await checkPackages();
  if (violations.length) {
    console.error(violations.join('\n'));
    process.exitCode = 1;
  } else console.log('Package architecture boundaries passed.');
}
