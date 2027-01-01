import { copyFile, link, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Puts an executable of this name in the directory, which runs the CommonJS `script` instead of a file: Windows starts
// neither a script with a shebang nor a `.cmd` file without a shell. Returns the environment variable that it needs.
export async function nodeExecutable(directory, name, script) {
  const node = await realpath(process.execPath);
  const executable = join(directory, process.platform === 'win32' ? `${name}.exe` : name);
  try {
    await link(node, executable);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    await copyFile(node, executable);
  }
  const preload = join(directory, `${name}-fixture.cjs`);
  await writeFile(preload, script);
  return { NODE_OPTIONS: `--require ${JSON.stringify(preload.replaceAll('\\', '/'))}` };
}
