// The grammars add themselves to the core, in dependency order. Only the token streams are used.
import Prism from 'prismjs/components/prism-core.js';
import 'prismjs/components/prism-markup.js';
import 'prismjs/components/prism-css.js';
import 'prismjs/components/prism-clike.js';
import 'prismjs/components/prism-javascript.js';
import 'prismjs/components/prism-typescript.js';
import 'prismjs/components/prism-jsx.js';
import 'prismjs/components/prism-tsx.js';
import 'prismjs/components/prism-json.js';
import 'prismjs/components/prism-python.js';
import 'prismjs/components/prism-bash.js';
import 'prismjs/components/prism-yaml.js';
import 'prismjs/components/prism-go.js';
import 'prismjs/components/prism-rust.js';
import 'prismjs/components/prism-sql.js';
import 'prismjs/components/prism-markdown.js';

// The extensions of each language, which are also its names after a Markdown fence.
const languageNames = {
  markdown: 'md markdown mdown mkd',
  javascript: 'js mjs cjs javascript',
  jsx: 'jsx',
  typescript: 'ts mts cts typescript',
  tsx: 'tsx',
  json: 'json jsonc',
  python: 'py pyw python',
  bash: 'sh bash zsh ksh shell bashrc bash_profile bash_login profile zshrc zprofile zshenv zlogin',
  yaml: 'yaml yml',
  markup: 'html htm xml svg mathml markup',
  css: 'css',
  go: 'go golang',
  rust: 'rs rust',
  sql: 'sql',
};
const languages = new Map(
  Object.entries(languageNames).flatMap(([language, names]) => names.split(' ').map((name) => [name, language])),
);

const roleTokens = {
  comment: 'comment prolog doctype',
  keyword: 'keyword boolean atrule',
  string: 'string char attr-value cdata regex regex-source template-punctuation',
  number: 'number constant',
  function: 'function function-variable method macro',
  type: 'class-name builtin tag selector',
  property: 'property attr-name variable parameter',
  operator: 'operator',
  punctuation: 'punctuation entity',
  heading: 'title',
  emphasis: 'bold italic strike important',
  link: 'url url-reference',
  code: 'code code-snippet code-block code-language',
};
const roles = new Map(
  Object.entries(roleTokens).flatMap(([role, tokens]) => tokens.split(' ').map((token) => [token, role])),
);

function sourceText(stream) {
  if (typeof stream === 'string') return stream;
  if (Array.isArray(stream)) return stream.map(sourceText).join('');
  return sourceText(stream.content);
}

// `2 * 3 * 4` is no emphasis: the text between the marks starts and ends without a space.
function isEmphasis({ content }) {
  const text = sourceText(content);
  const mark = /^(\*+|_+)/.exec(text)?.[0].length ?? 0;
  return !/^\s|\s$/.test(text.slice(mark, text.length - mark));
}

function roleOf(token) {
  if ((token.type === 'bold' || token.type === 'italic') && !isEmphasis(token)) return undefined;
  const type = [token.type, ...[token.alias ?? []].flat()].find((name) => roles.has(name));
  return roles.get(type);
}

function appendSpan(lines, text, role) {
  for (const [index, part] of text.split('\n').entries()) {
    if (index) lines.push([]);
    if (!part) continue;
    const line = lines.at(-1);
    const previous = line.at(-1);
    if (previous && previous.role === role) previous.text += part;
    else line.push({ text: part, role });
  }
}

function appendTokens(lines, stream, inherited) {
  if (typeof stream === 'string') return appendSpan(lines, stream, inherited);
  if (Array.isArray(stream)) return stream.forEach((token) => appendTokens(lines, token, inherited));
  const role = stream.type === 'interpolation' ? inherited : (roleOf(stream) ?? inherited);
  appendTokens(lines, stream.content, role);
}

function tokenizeLines(lines, language) {
  if (!lines.length) return [];
  const environment = { code: lines.join('\n'), grammar: Prism.languages[language], language };
  Prism.hooks.run('before-tokenize', environment);
  environment.tokens = Prism.tokenize(environment.code, environment.grammar);
  // JSX tells the text of a tag from its expressions here.
  Prism.hooks.run('after-tokenize', environment);
  const result = [[]];
  appendTokens(result, environment.tokens);
  return result;
}

const plainLines = (lines) => lines.map((text) => (text ? [{ text }] : []));
const headingLine = /^ {0,3}#{1,6}(?:[\t ]|$)/;
const tableRule = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/;

function tableEnd(lines, start) {
  if (!lines[start].includes('|') || !tableRule.test(lines[start + 1] ?? '')) return start;
  let end = start + 2;
  while (lines[end]?.includes('|')) end += 1;
  return end;
}

// The end of a heading, a table or a blank line, which are read on their own. `start` anywhere else.
function blockEnd(lines, start) {
  if (!lines[start].trim() || headingLine.test(lines[start])) return start + 1;
  return tableEnd(lines, start);
}

function highlightProse(lines) {
  const result = [];
  let paragraph = 0;
  let index = 0;
  while (index < lines.length) {
    const end = blockEnd(lines, index);
    if (end === index) {
      index += 1;
      continue;
    }
    result.push(...tokenizeLines(lines.slice(paragraph, index), 'markdown'));
    result.push(...tokenizeLines(lines.slice(index, end), 'markdown'));
    index = end;
    paragraph = end;
  }
  return [...result, ...tokenizeLines(lines.slice(paragraph), 'markdown')];
}

function openingFence(line) {
  const [, marks, info] = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
  if (!marks || (marks[0] === '`' && info.includes('`'))) return undefined;
  const [name] = info.trim().split(/\s+/, 1);
  return {
    closing: new RegExp(`^ {0,3}${marks[0]}{${marks.length},}\\s*$`),
    language: languages.get(name.toLowerCase()),
  };
}

function highlightMarkdown(lines) {
  const result = [];
  let prose = 0;
  let index = 0;
  while (index < lines.length) {
    const fence = openingFence(lines[index]);
    index += 1;
    if (!fence) continue;
    const found = lines.findIndex((line, position) => position >= index && fence.closing.test(line));
    const end = found < 0 ? lines.length : found;
    result.push(...highlightProse(lines.slice(prose, index - 1)), [{ text: lines[index - 1], role: 'code' }]);
    result.push(...highlightLanguage(lines.slice(index, end), fence.language));
    if (found >= 0) result.push([{ text: lines[end], role: 'code' }]);
    index = end + 1;
    prose = index;
  }
  return [...result, ...highlightProse(lines.slice(prose))];
}

function highlightLanguage(lines, language) {
  if (!language) return plainLines(lines);
  return language === 'markdown' ? highlightMarkdown(lines) : tokenizeLines(lines, language);
}

// The lines of a file as `{ text, role }` spans. The text is never changed, and an unknown language stays plain.
export function highlightSource(path, lines) {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  const dot = name.lastIndexOf('.');
  return highlightLanguage(lines, dot < 0 ? undefined : languages.get(name.slice(dot + 1)));
}
