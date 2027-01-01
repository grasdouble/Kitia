// The sample repositories of the demo. No repository is ever read: these texts are all there is.

export interface SampleResource {
  kind: 'skill' | 'agent' | 'instruction';
  id: string;
  description: string;
  license: string;
  /** The directory of a skill, or the file of anything else. */
  path: string;
  /** The files of each revision by path, the newest revision first. */
  revisions: Record<string, string>[];
}

export interface SamplePlugin {
  name: string;
  description: string;
  version: string;
}

export interface SampleRepository {
  /** The commit that the catalog of the demo starts from: its position in `commits`. */
  indexedAt: number;
  marketplace?: string;
  resources: SampleResource[];
  plugins: SamplePlugin[];
}

const commit = (prefix: string, date: string, message: string) => ({ ref: prefix.padEnd(40, '0'), date, message });

/** The history that every sample repository shares, the newest commit first. */
export const commits = [
  commit('c8e4a21', '2026-12-15', 'docs: make the guidance more specific'),
  commit('7b2c610', '2026-11-03', 'feat: add the first version'),
];

const codeReview = (step: string) => `---
name: code-review
description: Review a change for correctness, security, and maintainability.
---

# Code review

1. Read the diff, then the code around it.
2. Check the edge cases against [the checklist](references/checklist.md).
3. ${step}
`;
const checklist = `# Checklist

- Is every new branch covered by a test?
- Can an input from outside reach a command or a query?
- Would a failure be visible to the user?
`;

const planner = (rule: string) => `---
name: planner
description: Turn a request into a small plan that can be checked.
---

Read the existing code before you propose a change.
${rule}
`;

const typescript = `---
applyTo: "**/*.ts"
---

# TypeScript

Prefer explicit types at public boundaries.

\`\`\`ts
export function parsePort(value: string): number | undefined {
  const port = Number(value);
  return Number.isInteger(port) && port > 0 ? port : undefined;
}
\`\`\`
`;

export const testingSkill = `---
name: testing
description: Write focused tests for what a user can observe.
---

# Testing

Assert public behavior, not implementation details.
Give every test its own fixture.
`;

/** By the `owner/name` of the repository, in lower case. */
export const repositories: Record<string, SampleRepository> = {
  'grasdouble/demo-toolkit': {
    indexedAt: 0,
    resources: [
      {
        kind: 'skill',
        id: 'testing',
        description: 'Write focused tests for what a user can observe.',
        license: 'MIT',
        path: 'skills/testing',
        revisions: [{ 'skills/testing/SKILL.md': testingSkill }],
      },
      {
        kind: 'skill',
        id: 'code-review',
        description: 'Review a change for correctness, security, and maintainability.',
        license: 'MIT',
        path: 'skills/code-review',
        revisions: [
          {
            'skills/code-review/SKILL.md': codeReview('Report each finding with its file and its line.'),
            'skills/code-review/references/checklist.md': checklist,
          },
          {
            'skills/code-review/SKILL.md': codeReview('Report what you found.'),
            'skills/code-review/references/checklist.md': checklist,
          },
        ],
      },
      {
        kind: 'instruction',
        id: 'typescript',
        description: 'TypeScript conventions for a project.',
        license: 'MIT',
        path: 'instructions/typescript.md',
        revisions: [{ 'instructions/typescript.md': typescript }],
      },
    ],
    plugins: [],
  },
  'grasdouble/demo-team': {
    indexedAt: 1,
    marketplace: 'demo-team',
    resources: [
      {
        kind: 'agent',
        id: 'planner',
        description: 'Turn a request into a small plan that can be checked.',
        license: 'Apache-2.0',
        path: 'agents/planner.md',
        revisions: [
          { 'agents/planner.md': planner('End each step with the command that proves it.') },
          { 'agents/planner.md': planner('Keep each step small.') },
        ],
      },
      {
        kind: 'skill',
        id: 'release-notes',
        description: 'Explain a release by what changes for its users.',
        license: 'Apache-2.0',
        path: 'skills/release-notes',
        revisions: [
          {
            'skills/release-notes/SKILL.md': `---
name: release-notes
description: Explain a release by what changes for its users.
---

# Release notes

Start with what a user can do now.
Give the migration steps of every breaking change.
`,
          },
        ],
      },
    ],
    plugins: [
      { name: 'release-kit', description: 'A command that prepares a release.', version: '1.2.0' },
      {
        name: 'docs-kit',
        description: 'A command that keeps the documentation of a project current.',
        version: '0.4.1',
      },
    ],
  },
};

/** What the demo shows for a repository or another source that it does not have. It says so itself, wherever it is listed. */
export function unreadRepository(repository: string): SampleRepository {
  const description = `Sample: the demo did not read ${repository}.`;
  const id = 'sample-skill';
  return {
    indexedAt: 0,
    marketplace: /[\w.-]+(?=[^\w.-]*$)/.exec(repository)?.[0] ?? 'marketplace',
    resources: [
      {
        kind: 'skill',
        id,
        description,
        license: 'not-declared',
        path: `skills/${id}`,
        revisions: [
          { [`skills/${id}/SKILL.md`]: `---\nname: ${id}\ndescription: ${description}\n---\n\n${description}\n` },
        ],
      },
    ],
    plugins: [{ name: 'sample-plugin', description, version: '0.0.0' }],
  };
}

export const localNotes = `---
name: local-notes
description: Sample skill that Kitia did not install.
---

Keep the notes of a meeting short, with one owner for each action.
`;
