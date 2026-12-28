// They would send the commands of a checkout to the repository Kitia was started from, as inside a Git hook.
const repositoryVariables = new Set([
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_COMMON_DIR',
  'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_NAMESPACE',
  'GIT_PREFIX',
]);

const helper = 'credential.https://github.com.helper';

// The environment for Git commands that reach a repository: the login of the GitHub CLI also serves Git, alone: the empty
// helper drops the ones of the user, which can hold another account. A missing login is an error instead of a question on the terminal, which a dashboard may own. `settings` are more Git settings,
// as `[key, value]`, that win over the ones of the user.
export function gitEnvironment(env = process.env, settings = []) {
  const count = Number(env.GIT_CONFIG_COUNT) || 0;
  const all = [[helper, ''], [helper, '!gh auth git-credential'], ...settings];
  const inherited = Object.entries(env).filter(([name]) => !repositoryVariables.has(name));
  const configured = all.flatMap(([key, value], index) => [
    [`GIT_CONFIG_KEY_${count + index}`, key],
    [`GIT_CONFIG_VALUE_${count + index}`, value],
  ]);
  return {
    ...Object.fromEntries([...inherited, ...configured]),
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: String(count + all.length),
  };
}
