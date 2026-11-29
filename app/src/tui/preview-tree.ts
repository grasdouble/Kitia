import type { PreviewTreeEntry } from '../core/inspection/model.js';

type Branch = Map<string, Branch | null>;

export function formatPreviewTree(root: string, entries: PreviewTreeEntry[]): string[] {
  const tree: Branch = new Map();
  for (const { path, type } of entries) {
    let branch = tree;
    const parts = path.split('/');
    for (let index = 0; index < parts.length; index += 1) {
      const name = parts[index];
      if (index === parts.length - 1 && type === 'file') {
        if (!branch.has(name)) branch.set(name, null);
        break;
      }
      let children = branch.get(name);
      if (!children) {
        children = new Map();
        branch.set(name, children);
      }
      branch = children;
    }
  }

  const lines = [`${root}/`];
  function append(branch: Branch, indent: string) {
    let remaining = branch.size;
    for (const [name, children] of branch) {
      const last = --remaining === 0;
      lines.push(`${indent}${last ? '└──' : '├──'} ${name}${children ? '/' : ''}`);
      if (children?.size) append(children, `${indent}${last ? '    ' : '│   '}`);
    }
  }
  append(tree, '');
  return lines;
}
