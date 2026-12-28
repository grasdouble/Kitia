const terminalControlCharacters = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

export function safeText(value) {
  return typeof value === 'string' ? value.replace(terminalControlCharacters, ' ') : value;
}
