import { useEffect, useState } from 'react';

import type { SourceInspection } from '../../application/catalog-preview.js';
import type { ResourceInspection } from '../../core/inspection/model.js';
import { PageLoader } from './page-loader.js';
import { readSessionJson } from './session-api.js';
import { SessionDialog } from './session-dialog.js';
import { SourceCode } from './source-code.js';

type Inspection = ResourceInspection | SourceInspection;

type TreeNode = { name: string; path: string; file: boolean; children: Map<string, TreeNode> };

function buildTree(inspection: Inspection): Map<string, TreeNode> {
  const root = new Map<string, TreeNode>();
  for (const { path, type } of inspection.treeEntries) {
    const parts = path.split('/');
    let branch = root;
    let prefix = '';
    for (const [index, name] of parts.entries()) {
      prefix += prefix ? `/${name}` : name;
      let node = branch.get(name);
      if (!node) {
        node = { name, path: prefix, file: type === 'file' && index === parts.length - 1, children: new Map() };
        branch.set(name, node);
      }
      branch = node.children;
    }
  }
  return root;
}

const treeIconPaths = {
  folder: 'M2 5h5l2 2h9v10H2z',
  file: 'M5 2h6l4 4v12H5zM11 2v4h4',
  markdown: 'M2 5h16v10H2zM5 12V8l2 2 2-2v4m4-4v4m-2-2 2 2 2-2',
  script: 'M5 2h6l4 4v12H5zM11 2v4h4M8 14l4-4m-2 4h2',
  markup: 'm7 6-4 4 4 4m6-8 4 4-4 4m-2-9-2 10',
  style: 'M3 5h14M5 10h10M7 15h6M7 3v4m6 1v4m-3 1v4',
  data: 'M7 3H6a2 2 0 0 0-2 2v2a3 3 0 0 1-2 3 3 3 0 0 1 2 3v2a2 2 0 0 0 2 2h1m6-14h1a2 2 0 0 1 2 2v2a3 3 0 0 0 2 3 3 3 0 0 0-2 3v2a2 2 0 0 1-2 2h-1',
  shell: 'M2 4h16v12H2z m3 4 2 2-2 2m5 0h4',
  image: 'M2 3h16v14H2zM2 14l5-5 4 4 3-3 4 4M14 7h.01',
} as const;

type TreeIconKind = keyof typeof treeIconPaths;
const fileIconKinds: Record<string, TreeIconKind> = {
  md: 'markdown',
  mdx: 'markdown',
  js: 'script',
  jsx: 'script',
  mjs: 'script',
  cjs: 'script',
  ts: 'script',
  tsx: 'script',
  mts: 'script',
  cts: 'script',
  html: 'markup',
  htm: 'markup',
  xml: 'markup',
  css: 'style',
  scss: 'style',
  less: 'style',
  json: 'data',
  jsonc: 'data',
  yaml: 'data',
  yml: 'data',
  toml: 'data',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  svg: 'image',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
};

function TreeIcon({ kind }: { kind: TreeIconKind }) {
  return (
    <svg
      className="source-tree-icon"
      data-kind={kind}
      viewBox="0 0 20 20"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={treeIconPaths[kind]} />
    </svg>
  );
}

function fileIconKind(name: string): TreeIconKind {
  const dot = name.lastIndexOf('.');
  if (dot < 0) return 'file';
  const extension = name.slice(dot + 1).toLowerCase();
  return Object.hasOwn(fileIconKinds, extension) ? fileIconKinds[extension] : 'file';
}

function SourceTree({
  nodes,
  selected,
  available,
  onSelect,
}: {
  nodes: Map<string, TreeNode>;
  selected: string | undefined;
  available: Set<string>;
  onSelect: (path: string) => void;
}) {
  return (
    <ul className="source-tree">
      {[...nodes.values()].map(({ name, path, file, children }) => (
        <li key={path}>
          {file ? (
            available.has(path) ? (
              <button
                className="source-tree-row source-tree-file"
                type="button"
                aria-pressed={selected === path}
                onClick={() => onSelect(path)}
              >
                <TreeIcon kind={fileIconKind(name)} />
                <span>{name}</span>
              </button>
            ) : (
              <span className="source-tree-row source-tree-file source-tree-unavailable">
                <TreeIcon kind={fileIconKind(name)} />
                <span>
                  {name}
                  <small>Not included in preview</small>
                </span>
              </span>
            )
          ) : (
            <details open>
              <summary className="source-tree-row">
                <span className="source-tree-chevron" aria-hidden="true" />
                <TreeIcon kind="folder" />
                <span>{name}</span>
              </summary>
              <SourceTree nodes={children} selected={selected} available={available} onSelect={onSelect} />
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}

export function InspectionDialog({
  title,
  subtitle,
  endpoint,
  token,
  onClose,
  auditScope = 'Catalog audit covers the pinned source entry file.',
}: {
  title: string;
  subtitle: string;
  endpoint: string;
  token: string;
  onClose: () => void;
  auditScope?: string;
}) {
  const [result, setResult] = useState<{
    inspection: Inspection;
    tree: Map<string, TreeNode>;
    available: Set<string>;
  }>();
  const [file, setFile] = useState<string>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    void readSessionJson<Inspection>(endpoint, token, controller.signal).then(
      (inspection) =>
        setResult({
          inspection,
          tree: buildTree(inspection),
          available: new Set(inspection.files.map(({ path }) => path)),
        }),
      (failure: unknown) => {
        if (!controller.signal.aborted)
          setError(failure instanceof Error ? failure.message : 'Could not inspect the resource.');
      },
    );
    return () => controller.abort();
  }, [endpoint, token]);
  const inspection = result?.inspection;
  const selected = inspection?.files.find(({ path }) => path === file) ?? inspection?.files[0];
  const audit = inspection?.audit;
  return (
    <SessionDialog title={title} subtitle={subtitle} closeLabel="Close preview" onClose={onClose}>
      {error ? (
        <p role="alert">{error}</p>
      ) : !result ? (
        <PageLoader label="Reading source files…" variant="dialog" />
      ) : (
        <div className="inspection-layout">
          <section className="panel source-file" aria-labelledby="source-heading">
            <h3 id="source-heading">Source</h3>
            {selected ? (
              <>
                <p>
                  <code>{selected.path}</code>
                </p>
                <SourceCode {...selected} />
              </>
            ) : (
              <p>No previewable files.</p>
            )}
          </section>
          <div className="inspection-sidebar">
            <section className="panel source-tree-panel" aria-labelledby="tree-heading">
              <h3 id="tree-heading">Source tree</h3>
              <SourceTree
                nodes={result.tree}
                selected={selected?.path}
                available={result.available}
                onSelect={setFile}
              />
            </section>
            <section className="panel" aria-labelledby="audit-heading">
              <h3 id="audit-heading">Audit report</h3>
              {'origin' in result.inspection ? <p>{auditScope}</p> : null}
              {!audit ? (
                <p>Audit report unavailable; no result was returned.</p>
              ) : (
                <>
                  <p>
                    {audit.coverage.analyzed} of {audit.coverage.discovered} files analyzed.{' '}
                    {audit.coverage.complete ? 'No files skipped.' : 'Coverage incomplete.'}
                  </p>
                  {!audit.findings.length && audit.coverage.analyzed > 0 ? (
                    <p>No configured audit rules matched.</p>
                  ) : null}
                  <p>This is not a safety guarantee.</p>
                  {audit.findings.length ? (
                    <ul>
                      {audit.findings.map(({ code, path, line, message }, index) => (
                        <li key={`${path}:${line}:${code}:${index}`}>
                          <code>
                            {path}:{line}
                          </code>{' '}
                          · <strong>{code}</strong>: {message}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {audit.coverage.skipped.length ? (
                    <>
                      <h4>Skipped files</h4>
                      <ul>
                        {audit.coverage.skipped.map(({ path, reason }) => (
                          <li key={path}>
                            <code>{path}</code>: {reason}
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                </>
              )}
            </section>
          </div>
        </div>
      )}
    </SessionDialog>
  );
}
