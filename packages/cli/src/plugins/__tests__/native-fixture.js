import { copyFile, link, realpath, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';

export async function nativeFixtureEnvironment(bin, commands, script) {
  const node = await realpath(process.execPath);
  for (const command of commands) {
    const executable = join(bin, process.platform === 'win32' ? `${command}.exe` : command);
    try {
      await link(node, executable);
    } catch (error) {
      if (error.code !== 'EXDEV') throw error;
      await copyFile(node, executable);
    }
  }
  const preload = join(bin, 'fixture.cjs');
  // Node resolves the first command argument as a script path before loading the preload.
  await writeFile(
    preload,
    `process.argv.splice(1, 1, process.argv0, require('node:path').basename(process.argv[1]));
const writeOutput = (value) => require('node:fs').writeSync(1, value);
const writeError = (value) => require('node:fs').writeSync(2, value);
${script}
process.exit();
`,
  );
  return {
    ...process.env,
    PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
    NODE_OPTIONS: `--require ${JSON.stringify(preload.replaceAll('\\', '/'))}`,
  };
}
