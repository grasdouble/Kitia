import assert from 'node:assert/strict';
import test from 'node:test';

import { violationsFor } from '../check-package-architecture.mjs';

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
      violation.includes('legacy app/web'),
    ),
  );
  assert.ok(
    violationsFor('import "@grasdouble/kitia-web";', 'packages/domain/src/index.ts').some((violation) =>
      violation.includes('legacy app/web'),
    ),
  );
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
