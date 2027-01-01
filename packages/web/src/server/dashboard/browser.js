import { spawn } from 'node:child_process';

function browserCommand(url) {
  if (process.platform === 'win32') return ['rundll32.exe', ['url.dll,FileProtocolHandler', url]];
  return [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
}

export function showBrowser(url, stderr) {
  const [command, args] = browserCommand(url);
  const child = spawn(command, args, { stdio: 'ignore', windowsHide: true });
  const reportFailure = () => stderr.write('Could not open the browser automatically. Open the session URL above.\n');
  child.once('error', reportFailure);
  child.once('exit', (code) => {
    if (code !== 0) reportFailure();
  });
  child.unref();
}
