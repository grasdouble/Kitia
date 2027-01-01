import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

// Catalogs are on github.com, whichever host the user works with, and nothing can be asked on the terminal.
const githubSettings = { GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', GH_DEBUG: '', GH_NO_UPDATE_NOTIFIER: '1' };
const commandTimeout = 45_000;

// Runs the GitHub CLI with `run(args)`: the one of the caller, or `gh` itself.
export function createGithubRunner({ runGithubCommand, cwd, env = process.env } = {}) {
  if (typeof runGithubCommand === 'function') return (args) => runGithubCommand(args);
  return async (args) => {
    const { stdout, stderr } = await exec('gh', args, {
      cwd,
      env: { ...env, ...githubSettings },
      timeout: commandTimeout,
      maxBuffer: 8 * 1024 * 1024,
    });
    return { stdout: stdout.trim(), stderr: stderr.trim() };
  };
}

// A failed command of the GitHub CLI tells its whole command line. These errors say what GitHub refused instead.

const missing = 'GitHub CLI is required to contribute. Install gh and run gh auth login.';
const verify = 'Verify the active gh account and repository permissions.';

function requestedPath(args) {
  if (args[0] === 'api') return args[1].split('?')[0];
  return args[0] === 'pr' ? `repos/${args[args.indexOf('--repo') + 1]}/pulls` : undefined;
}

function refusal(args, error) {
  const status = /\bHTTP (\d{3})\b/.exec(error.stderr)?.[1];
  const details = [status && `HTTP ${status}`, requestedPath(args)].filter(Boolean).join(', ');
  const message = `GitHub rejected the contribution request${details && ` (${details})`}. ${verify}`;
  return Object.assign(new Error(message, { cause: error }), { refused: true, status: Number(status) || undefined });
}

function readableFailure(args, error) {
  if (error.code === 'ENOENT' && error.syscall?.startsWith('spawn')) return new Error(missing, { cause: error });
  return error.cmd ? refusal(args, error) : error;
}

// Runs the GitHub CLI with `run(args)`, with readable errors.
export function readableGithub(run) {
  return async (args) => {
    try {
      return await run(args);
    } catch (error) {
      throw readableFailure(args, error);
    }
  };
}

export function isNotFound(error) {
  return error.refused ? error.status === 404 : /not found|404/i.test(`${error.message} ${error.stderr ?? ''}`);
}

// The answer of the GitHub API, as an object.
export async function githubApi(runGithub, path, options = []) {
  const { stdout } = await runGithub(['api', path, '--hostname', 'github.com', ...options]);
  try {
    return JSON.parse(stdout);
  } catch (error) {
    throw refusal(['api', path], error);
  }
}

// The same, or nothing when it does not exist.
export function optionalGithubApi(runGithub, path) {
  return githubApi(runGithub, path).catch((error) => {
    if (!isNotFound(error)) throw error;
  });
}
