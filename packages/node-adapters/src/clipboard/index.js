import { execFile } from 'node:child_process';

function clipboardCommands(platform) {
  if (platform === 'darwin') return [['pbcopy', []]];
  if (platform === 'win32') return [['clip', []]];
  if (platform === 'linux')
    return [
      ['wl-copy', []],
      ['xclip', ['-selection', 'clipboard']],
    ];
  throw new Error(`Clipboard access is not supported on ${platform}.`);
}

function completeCommand(resolve, reject, error) {
  if (error) reject(error);
  else resolve();
}

function runClipboardCommand(program, args, text, execute) {
  return new Promise((resolve, reject) => {
    const child = execute(program, args, completeCommand.bind(null, resolve, reject));
    child.stdin?.once('error', reject);
    child.stdin?.end(text);
  });
}

async function tryLinuxClipboard(text, args, execute) {
  try {
    await runClipboardCommand(args.length ? 'xclip' : 'wl-copy', args, text, execute);
    return true;
  } catch {
    return false;
  }
}

export async function copyTextToClipboard(text, { platform = process.platform, execute = execFile } = {}) {
  const commands = clipboardCommands(platform);
  if (platform !== 'linux') {
    const [program, args] = commands[0];
    await runClipboardCommand(program, args, text, execute);
    return;
  }
  if (await tryLinuxClipboard(text, [], execute)) return;
  if (await tryLinuxClipboard(text, ['-selection', 'clipboard'], execute)) return;
  throw new Error('Clipboard access requires wl-copy or xclip on Linux.');
}
