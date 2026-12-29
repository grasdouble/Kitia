import { EventEmitter } from 'events';

import browserProcess from 'process/browser';

const events = new EventEmitter();
const unsupported = (facility) => {
  throw new Error(facility + ' is unavailable in the browser demo');
};
const hostStream = { write: () => unsupported('Host standard streams') };
export const env = {
  TERM: 'xterm-256color',
  COLORTERM: 'truecolor',
  FORCE_COLOR: '3',
  DEV: 'false',
};
export const cwd = () => '/';
// Without the title that this shim has, xterm.js would take the browser for Node, and forget which system and browser
// it runs on: Option would not select text on macOS.
const { title: _title, ...shim } = browserProcess;
const process = {
  ...shim,
  env,
  argv: [],
  platform: 'browser',
  cwd,
  stdout: hostStream,
  stderr: hostStream,
  stdin: { read: () => unsupported('Host standard input') },
  exit: () => unsupported('Process exit'),
  kill: () => unsupported('Process signals'),
};
for (const method of [
  'on',
  'once',
  'off',
  'emit',
  'addListener',
  'removeListener',
  'removeAllListeners',
  'listenerCount',
  'listeners',
]) {
  process[method] = events[method].bind(events);
}
export default process;
