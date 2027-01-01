import { access as nodeAccess, mkdir as nodeMkdir, writeFile as nodeWriteFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const MARKER = 'onboarding-complete';

export function createOnboardingAdapter({
  env = process.env,
  home = homedir(),
  access = nodeAccess,
  mkdir = nodeMkdir,
  writeFile = nodeWriteFile,
} = {}) {
  const configHome = env.KITIA_CONFIG_DIR || join(home, '.config', 'kitia');
  const markerPath = join(configHome, MARKER);

  return {
    async hasSeenOnboarding() {
      return access(markerPath)
        .then(() => true)
        .catch((error) => (error?.code === 'ENOENT' ? false : Promise.reject(error)));
    },
    async markOnboardingComplete() {
      await mkdir(configHome, { recursive: true });
      await writeFile(markerPath, '1\n');
    },
  };
}
