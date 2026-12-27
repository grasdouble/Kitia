import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { checkPackages, violationsFor } from '../check-package-architecture.mjs';

const legacyCases = [
  ['ordinary legacy import', 'import value from "../../../app/src/core/value.js";', 'packages/domain/src/index.ts'],
  [
    'type-only legacy import',
    'import type { Value } from "../../../app/src/core/value.js";',
    'packages/application/src/index.ts',
  ],
  ['dynamic legacy import', 'const value = import("../../../web/src/site.js");', 'packages/domain/src/index.ts'],
  ['legacy re-export', 'export { value } from "../../../app/src/core/value.js";', 'packages/react-ui/src/index.ts'],
];
const forbiddenGraphs = [
  'packages/domain/src/index.ts',
  'packages/application/src/index.ts',
  'packages/react-ui/src/index.ts',
  'packages/web/client/index.ts',
  'packages/web/src/client/index.ts',
];
const adapterCases = [
  'import { read } from "@grasdouble/kitia-node-adapters";',
  'import type { Port } from "@grasdouble/kitia-node-adapters";',
  'const adapter = import("@grasdouble/kitia-node-adapters");',
  'export { read } from "@grasdouble/kitia-node-adapters";',
];
const builtinCases = [
  'import { readFile } from "node:fs/promises";',
  'import type { Stats } from "fs";',
  'const fs = import("node:fs");',
  'export { readFile } from "node:fs/promises";',
];

test('all source import forms reject legacy implementation paths', () => {
  for (const [label, source, file] of legacyCases) {
    assert.ok(
      violationsFor(source, file).some((violation) => violation.includes('legacy app/web')),
      `${label} must be rejected`,
    );
  }
  assert.ok(
    violationsFor('import "app/core/value";', 'packages/domain/src/index.ts').some((violation) =>
      violation.includes('legacy app/web'),
    ),
  );
});

test('all four browser-safe graphs reject every node-adapters import form', () => {
  for (const file of forbiddenGraphs) {
    for (const source of adapterCases) {
      assert.ok(
        violationsFor(source, file).some((violation) => violation.includes('node-adapters')),
        `${file} must reject ${source}`,
      );
    }
  }
  assert.ok(
    violationsFor('import "../../../node-adapters/src/fs.js";', 'packages/application/src/nested/index.ts').some(
      (violation) => violation.includes('node-adapters'),
    ),
  );
});

test('browser-safe package unit tests may import Node built-ins', () => {
  const files = [
    'packages/domain/src/catalogs/__tests__/catalogs.test.js',
    'packages/application/src/catalogs/__tests__/catalogs.test.js',
    'packages/react-ui/src/catalogs/__tests__/catalogs.test.js',
    'packages/web/src/client/catalogs/__tests__/catalogs.test.js',
  ];
  for (const file of files) {
    assert.deepEqual(violationsFor('import test from "node:test";', file), [], `${file} is a Node test file`);
  }
  assert.ok(
    violationsFor(
      'import { filterCatalogResources } from "../../../../domain/src/catalogs/index.js";',
      'packages/application/src/catalogs/__tests__/catalogs.test.js',
    ).some((violation) => violation.includes('relative import across package boundaries')),
  );
});

test('all four browser-safe graphs reject every Node built-in import form', () => {
  for (const file of forbiddenGraphs) {
    for (const source of builtinCases) {
      assert.ok(
        violationsFor(source, file).some((violation) => violation.includes('Node built-in')),
        `${file} must reject ${source}`,
      );
    }
  }
});

test('web server and client remain separate module graphs', () => {
  assert.deepEqual(violationsFor('import "@grasdouble/kitia-node-adapters";', 'packages/web/src/server/index.ts'), []);
  assert.deepEqual(violationsFor('import "node:fs";', 'packages/web/src/server/index.ts'), []);
  assert.ok(violationsFor('import "@grasdouble/kitia-react-ui";', 'packages/web/src/server/index.ts').length > 0);
  assert.deepEqual(violationsFor('import "@grasdouble/kitia-react-ui";', 'packages/web/src/client/index.ts'), []);
  assert.ok(violationsFor('import "@grasdouble/kitia-node-adapters";', 'packages/web/src/client/index.ts').length > 0);
  assert.ok(violationsFor('import "node:fs";', 'packages/web/src/client/index.ts').length > 0);
  assert.ok(
    violationsFor('import "../client/index.js";', 'packages/web/src/server/index.ts').some((violation) =>
      violation.includes('module graph'),
    ),
  );
  assert.ok(
    violationsFor('import "../server/index.js";', 'packages/web/src/client/index.ts').some((violation) =>
      violation.includes('module graph'),
    ),
  );
});

test('architecture graph rejects undeclared package directions and legacy aliases', () => {
  assert.ok(
    violationsFor('import "@grasdouble/kitia-cli";', 'packages/domain/src/index.ts').some((violation) =>
      violation.includes("dependency on 'cli'"),
    ),
  );
  assert.ok(
    violationsFor('import "@grasdouble/kitia";', 'packages/domain/src/index.ts').some((violation) =>
      violation.includes("dependency on 'kitia'"),
    ),
  );
  assert.ok(
    violationsFor('import "@grasdouble/kitia-web";', 'packages/domain/src/index.ts').some((violation) =>
      violation.includes('legacy app/web'),
    ),
  );
});

test('renamed legacy package and its subpaths cannot enter the new package graph', () => {
  const cases = [
    'import "@grasdouble/kitia-legacy";',
    'import type { Value } from "@grasdouble/kitia-legacy/src/core/value.js";',
    'const legacy = import("@grasdouble/kitia-legacy/src/core/value.js");',
    'export { value } from "@grasdouble/kitia-legacy/src/core/value.js";',
  ];
  for (const source of cases) {
    assert.match(violationsFor(source, 'packages/domain/src/index.ts').join('\n'), /legacy app\/web/, source);
  }
});

test('architecture scan includes shipping composition source and manifest', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'kitia-architecture-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const src = join(base, 'kitia', 'src');
  await mkdir(src, { recursive: true });
  await writeFile(join(src, 'package-entry.mjs'), 'import "@grasdouble/kitia-node-adapters";');
  await writeFile(
    join(base, 'kitia', 'package.json'),
    JSON.stringify({ dependencies: { '@grasdouble/kitia-legacy': 'workspace:*' } }),
  );
  const violations = (await checkPackages(base)).join('\n');
  assert.match(violations, /package-entry\.mjs: dependency on 'node-adapters' is forbidden/);
  assert.match(violations, /package\.json: legacy app\/web dependency '@grasdouble\/kitia-legacy' is forbidden/);
});

test('shipping composition may dispatch only to the three interface entry points', () => {
  const file = 'packages/kitia/src/package-entry.mjs';
  const dispatch = `
    import { runCli } from '@grasdouble/kitia-cli/command-line';
    import('@grasdouble/kitia-tui/dashboard');
    import('@grasdouble/kitia-local-web/server');
  `;
  assert.deepEqual(violationsFor(dispatch, file), []);
  assert.match(
    violationsFor('import "@grasdouble/kitia-local-web/client";', file).join('\n'),
    /dependency on 'web' is forbidden/,
  );
  assert.match(violationsFor('import "../../../app/src/kitia.ts";', file).join('\n'), /legacy app\/web/);
});

test('normal, type-only, dynamic, and re-export forms reject cross-interface imports', () => {
  const cases = [
    (target) => `import "@grasdouble/kitia-${target}";`,
    (target) => `import type { Screen } from "@grasdouble/kitia-${target}";`,
    (target) => `const screen = import("@grasdouble/kitia-${target}");`,
    (target) => `export { Screen } from "@grasdouble/kitia-${target}";`,
  ];
  const forbidden = {
    'packages/cli/src/index.ts': ['tui', 'local-web'],
    'packages/tui/src/index.ts': ['cli', 'local-web'],
    'packages/web/src/server/index.ts': ['cli', 'tui'],
  };
  for (const [file, targets] of Object.entries(forbidden)) {
    for (const target of targets) {
      for (const makeSource of cases) {
        const source = makeSource(target);
        const expected = target === 'local-web' ? 'web' : target;
        assert.ok(
          violationsFor(source, file).some((violation) => violation.includes(`dependency on '${expected}'`)),
          `${file} must reject ${source}`,
        );
      }
    }
  }
});
test('normal, type-only, dynamic, and re-export relative imports cannot cross package boundaries', () => {
  const cases = [
    'import { filterCatalogResources } from "../../../domain/src/catalogs/index.js";',
    'import type { Catalog } from "../../../domain/src/catalogs/index.js";',
    'const domain = import("../../../domain/src/catalogs/index.js");',
    'const domain = import(`../../../domain/src/catalogs/index.js`);',
    'type Catalog = import("../../../domain/src/catalogs/index.js").Catalog;',
    'import domain = require("../../../domain/src/catalogs/index.js");',
    'export { filterCatalogResources } from "../../../domain/src/catalogs/index.js";',
  ];
  for (const source of cases) {
    assert.ok(
      violationsFor(source, 'packages/application/src/catalog-management/index.js').some((violation) =>
        violation.includes('relative import across package boundaries'),
      ),
      `${source} must be rejected`,
    );
  }
  assert.deepEqual(
    violationsFor(
      'import { local } from "../catalogs/index.js";',
      'packages/application/src/catalog-management/index.js',
    ),
    [],
  );
});
test('CommonJS require calls cannot import across package boundaries', () => {
  const sources = [
    'const domain = require("../../../domain/src/catalogs/index.js");',
    'const domain = require(`../../../domain/src/catalogs/index.js`);',
    'const domain = module.require("../../../domain/src/catalogs/index.js");',
    'const domain = module["require"]("../../../domain/src/catalogs/index.js");',
    'const domain = module[`require`]("../../../domain/src/catalogs/index.js");',
  ];
  for (const source of sources) {
    assert.ok(
      violationsFor(source, 'packages/application/src/catalog-management/index.cjs').some((violation) =>
        violation.includes('relative import across package boundaries'),
      ),
      `${source} must be rejected`,
    );
  }
});

const crossPackageReexports = [
  ['named re-export', 'export { groupPluginOffers } from "@grasdouble/kitia-domain/catalogs";'],
  ['renamed re-export', 'export { groupPluginOffers as group } from "@grasdouble/kitia-domain/catalogs";'],
  ['type-only re-export', 'export type { Catalog } from "@grasdouble/kitia-domain/catalogs";'],
  ['star re-export', 'export * from "@grasdouble/kitia-domain/catalogs";'],
  ['namespace re-export', 'export * as catalogs from "@grasdouble/kitia-domain/catalogs";'],
  ['relative re-export', 'export { groupPluginOffers } from "../../../domain/src/catalogs/index.js";'],
  [
    'import then export',
    'import { groupPluginOffers } from "@grasdouble/kitia-domain/catalogs"; export { groupPluginOffers };',
  ],
  [
    'export before a renamed import',
    'export { group as offers }; import { groupPluginOffers as group } from "@grasdouble/kitia-domain/catalogs";',
  ],
  ['default import then export', 'import catalogs from "@grasdouble/kitia-domain/catalogs"; export { catalogs };'],
  [
    'namespace import then export',
    'import * as catalogs from "@grasdouble/kitia-domain/catalogs"; export { catalogs };',
  ],
  [
    'import then constant alias',
    'import { listCatalogs } from "@grasdouble/kitia-domain/catalogs"; export const listConfigured = listCatalogs;',
  ],
  [
    'namespace member alias',
    'import * as catalogs from "@grasdouble/kitia-domain/catalogs"; export const list = catalogs.listCatalogs;',
  ],
  [
    'constant alias exported later',
    'import { listCatalogs } from "@grasdouble/kitia-domain/catalogs"; const list = listCatalogs; export { list };',
  ],
  [
    'member of an aliased namespace',
    'import * as catalogs from "@grasdouble/kitia-domain/catalogs"; const domain = catalogs; export const list = domain.listCatalogs;',
  ],
  [
    'names destructured from a namespace and exported later',
    'import * as catalogs from "@grasdouble/kitia-domain/catalogs"; const { listCatalogs: list } = catalogs; export { list };',
  ],
  [
    'exported names destructured from a namespace',
    'import * as catalogs from "@grasdouble/kitia-domain/catalogs"; export const { listCatalogs: list } = catalogs;',
  ],
  [
    'import then default export',
    'import { listCatalogs } from "@grasdouble/kitia-domain/catalogs"; export default listCatalogs;',
  ],
];

function reexportViolations(source, file) {
  return violationsFor(source, file).filter((violation) => violation.includes('re-export of'));
}

test('production modules cannot re-export what another package defines', () => {
  for (const [label, source] of crossPackageReexports) {
    for (const file of ['packages/application/src/catalogs/index.ts', 'packages/cli/src/catalogs/index.ts']) {
      assert.equal(reexportViolations(source, file).length, 1, `${file} must reject ${label}`);
    }
  }
  assert.match(
    reexportViolations(
      'export { runCli } from "@grasdouble/kitia-cli/command-line";',
      'packages/kitia/src/entry.mjs',
    )[0],
    /re-export of 'runCli' from '@grasdouble\/kitia-cli\/command-line' is forbidden/,
  );
});

test('a destructured re-export names every forwarded binding', () => {
  const source = `import * as catalogs from "@grasdouble/kitia-domain/catalogs";
    export const { listCatalogs: list, presets = [], ...rest } = catalogs;`;
  assert.deepEqual(
    reexportViolations(source, 'packages/application/src/catalogs/index.js').map(
      (violation) => violation.match(/re-export of '([^']+)'/)[1],
    ),
    ['list', 'presets', 'rest'],
  );
});

test('test modules may re-export what another package defines', () => {
  for (const [label, source] of crossPackageReexports) {
    assert.deepEqual(reexportViolations(source, 'packages/application/src/catalogs/__tests__/ports.ts'), [], label);
  }
});

test('package entry points and functions that add behaviour are not cross-package re-exports', () => {
  const accepted = [
    'export { assessCatalogSnapshot } from "./installation-status.js";',
    'export * from "../inventory/index.js";',
    'export { runCatalogs } from "@grasdouble/kitia-application/catalogs";',
    'import { assess } from "./installation-status.js"; export { assess }; export const status = assess;',
    `import { filterCatalogResources } from "@grasdouble/kitia-domain/catalogs";
     export async function discover(query, { catalogIndex }) {
       const snapshot = await catalogIndex.read();
       return { resources: filterCatalogResources(snapshot.resources, query), empty: snapshot.empty };
     }`,
    `import { CATALOG_PRESETS } from "@grasdouble/kitia-domain/catalog-management";
     export const presetIds = CATALOG_PRESETS.map(({ id }) => id);`,
    `import { CATALOG_PRESETS } from "@grasdouble/kitia-domain/catalog-management";
     export const presetCount = CATALOG_PRESETS.length;`,
    `import { CATALOG_PRESETS } from "@grasdouble/kitia-domain/catalog-management";
     export const { length } = CATALOG_PRESETS;`,
    `import { createReview } from "@grasdouble/kitia-domain/contributions";
     const Review = createReview({ Text: "p" });
     export { Review };`,
  ];
  for (const source of accepted) {
    assert.deepEqual(violationsFor(source, 'packages/application/src/catalogs/index.js'), [], source);
  }
});
