const knownSecret =
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|\b(?:github_pat_[\w]{20,}|gh[pousr]_[\w]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16}|xox[baprs]-[\w-]{10,}|sk-(?:proj-)?[\w-]{20,}|AIza[\w-]{35})(?!\w)/i;

// What follows the first `:` of `scheme://user:password@`. Quotes and backslashes end a URL in code.
const urlPassword = /(?<=[a-z\d+.-]):\/\/[^\s/?#:"'`\\]*:([^\s/?#"'`\\]+)@/gi;
const placeholderWord =
  /^(?:(?:your|my)[-_]?)?(?:password|passwd|pass|pwd|secret|token|api[-_]?key|changeme|x-oauth-basic)(?:[-_]?here)?$/i;
// `<password>`, `[password]`, `{password}`, `${PASSWORD}`, `$PASSWORD`, `%s`, `***`, `xxx` or `...`. A `${NAME:-value}`
// gives a value, so it is not one.
const placeholderSyntax = /^(?:<[^<>]*>|\[[^[\]]*\]|\$?\{+[^{}:]+\}+|\$[A-Z_][A-Z\d_]*|%s|\*+|[xX]{3,}|\.{3,})$/;

// A phrase such as `your-api-key-goes-here` only has words of these lists, and one of the first. Any other word, or a
// digit, can be a part of a real value.
const markers = new Set(
  'your here goes change changeme replace insert enter example placeholder redacted dummy sample fake todo hidden masked removed'.split(
    ' ',
  ),
);
const plainWords = new Set(
  (
    'api key apikey token secret password passwd pass pwd credential credentials access auth bearer client private public ' +
    'db database user username account service server app admin github gitlab openai anthropic aws google azure slack ' +
    'value string name id the a an own real actual my me this it please now with by from for to of in and or before ' +
    'deploy deployment production prod'
  ).split(' '),
);

function isPhrase(text) {
  if (text.length > 100) return false;
  const words = text
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .split(/[-_.\s]+/)
    .filter(Boolean);
  const isMarker = (word) => markers.has(word) || /^(?:x{3,}|\*{3,})$/.test(word);
  return words.some(isMarker) && words.every((word) => isMarker(word) || plainWords.has(word));
}

const isPlaceholder = (password) =>
  placeholderSyntax.test(password) || placeholderWord.test(password.replace(/^\$/, '')) || isPhrase(password);

// The end of a URL without a password, before an `@` of the same line: `<http://host:3000>`, `|http://host:3000|` or
// `jdbc:sqlserver://host:1433;`. A password of that shape is not seen.
const startsWithPort = (password) => /^\d{1,5}[>|;]/.test(password);

const hasUrlPassword = (text) => {
  for (const [, password] of text.matchAll(urlPassword)) {
    if (!isPlaceholder(password) && !startsWithPort(password)) return true;
  }
  return false;
};

const assignment = /(?:api[_-]?key|token|secret|password|credential)["']?\s*[:=]\s*/gi;
// In a sentence, `token: authentication-rework` is not one: the value must have quotes.
const quotedSecret = /(?:api[_-]?key|token|secret|password|credential)\s*["']?\s*[:=]\s*["']([^\s"'${}<>]{12,})["']/gi;
// No more of an assignment is read, so that the time it takes does not depend on the text. A longer value is a real one.
const VALUE_LIMIT = 400;

// `[REDACTED]` or `[your-password]`: brackets also hold the values of a list.
function isBracketed(value) {
  const inner = /^\[([^[\]]*)\]$/.exec(value)?.[1];
  return inner !== undefined && (/^[A-Z_\s]+$/.test(inner) || isPhrase(inner));
}

function isPlaceholderValue(value) {
  if (value.length >= VALUE_LIMIT) return false;
  // What ends the value in code is not a part of it.
  return [value, value.replace(/[;,)}]+$/, ''), value.replace(/[;,)\]}.]+$/, '')].some((text) =>
    text.startsWith('[') ? isBracketed(text) : /^%[A-Z_][A-Z\d_]*%$/.test(text) || isPlaceholder(text),
  );
}

function isRealValue(text) {
  if (!/^[^\s"'${}<>]{12}/.test(text)) return false;
  return !isPlaceholderValue(/^[^\s"']+/.exec(text)[0]);
}

// `process.env.NAME`, `os.environ['NAME']` or `getenv('NAME')`: the value is elsewhere. A call can have a default value.
const reference = new RegExp(
  [
    String.raw`^(?:process|import\.meta)\.env(?:\.[A-Za-z_]\w*|\[["']\w+["']\])(?=[\s;,)\]}"'!|?+&]|$)`,
    String.raw`^os\.environ\[["']\w+["']\]`,
    String.raw`^(?:os\.environ\.get|os\.getenv|System\.getenv|Deno\.env\.get|getenv)\(\s*["']\w+["']\s*[,)]`,
  ].join('|'),
);
const shellDefault = /^\$\{[^{}\s:=-]+:?[-=]([^{}\s"']*)\}/;
const alternative = /^[!)\s]*(?:\|\||\?\?|\+|or\b)\s*/;

// Whether an expression holds a real value: directly, or as the default of a variable.
function holdsRealValue(expression) {
  let rest = expression;
  for (let match = reference.exec(rest); match; match = reference.exec(rest)) {
    rest = rest.slice(match[0].length);
    const next = match[0].endsWith(',') ? /^\s*/.exec(rest) : alternative.exec(rest);
    if (!next) return false;
    rest = rest.slice(next[0].length);
  }
  const text = rest.replace(/^["']/, '');
  return isRealValue(shellDefault.exec(text)?.[1] ?? text);
}

// A line break ends an expression, unless an operator before or after it goes on.
const lineEnd = String.raw`(?<![?:|+,(]\s*)\n(?!\s*(?:[?:+.)]|\|\||or\b))`;
// The parts of an expression that matter to find its end and its quoted values. What follows ` #` or `//` is a comment.
const expressionPart = new RegExp(
  [
    `(?<name>${reference.source.replaceAll('^', '')})`,
    String.raw`(?<quote>["'\x60])(?<quoted>(?:(?!\k<quote>)[^\\\n]|\\.)*)\k<quote>`,
    String.raw`(?<open>[([{])`,
    String.raw`(?<close>[)\]}])`,
    String.raw`(?<separator>,)`,
    `(?<end>;|${lineEnd}|\\s#|\\/\\/)`,
  ].join('|'),
  'g',
);

function depthChange({ name, open, close }) {
  if (open || name?.endsWith(',')) return 1;
  return close ? -1 : 0;
}

const isRealQuoted = (value) => value !== undefined && !/\s/.test(value) && isRealValue(value);

const withoutParentheses = (expression) => expression.replace(/^\(+/, '');

// Whether a real value is quoted anywhere in the expression that starts with a reference, as in `NAME ? NAME : 'value'`.
function quotesRealValue(expression) {
  if (!reference.test(withoutParentheses(expression))) return false;
  let depth = 0;
  for (const { groups } of expression.matchAll(expressionPart)) {
    depth += depthChange(groups);
    if (depth < 0 || groups.end || (groups.separator && depth === 0)) return false;
    if (isRealQuoted(groups.quoted)) return true;
  }
  // What follows the part that is read is not known.
  return expression.length >= VALUE_LIMIT;
}

function hasAssignedSecret(text) {
  for (const { 0: start, index } of text.matchAll(assignment)) {
    const from = index + start.length;
    const expression = text.slice(from, from + VALUE_LIMIT);
    if (holdsRealValue(withoutParentheses(expression)) || quotesRealValue(expression)) return true;
  }
  return false;
}

function hasQuotedSecret(text) {
  for (const [, value] of text.matchAll(quotedSecret)) if (!isPlaceholderValue(value)) return true;
  return false;
}

/** Whether a file can hold a secret. */
export const mayContainSecret = (text) => knownSecret.test(text) || hasUrlPassword(text) || hasAssignedSecret(text);

/** Whether a text in sentences can hold a secret. */
export const proseMayContainSecret = (text) => knownSecret.test(text) || hasUrlPassword(text) || hasQuotedSecret(text);
