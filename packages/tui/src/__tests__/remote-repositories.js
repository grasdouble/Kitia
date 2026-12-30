import { createServer } from 'node:http';

// Sets variables for the commands that the dashboard runs, until the test ends.
export function setVariables(t, settings) {
  const previous = Object.keys(settings).map((name) => [name, process.env[name]]);
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

// Git can use no transport: until the test ends, no repository is reachable.
export function unreachableRepositories(t) {
  setVariables(t, { GIT_ALLOW_PROTOCOL: 'none' });
}

// Git waits for an answer about every GitHub repository until the returned function is called. They do not exist.
export async function heldRepositories(t) {
  const { promise: released, resolve: release } = Promise.withResolvers();
  const server = createServer(async (_request, response) => {
    await released;
    response.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    release();
    server.close();
  });
  setVariables(t, {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `url.http://127.0.0.1:${server.address().port}/.insteadOf`,
    GIT_CONFIG_VALUE_0: 'https://github.com/',
    NO_PROXY: '127.0.0.1',
  });
  return release;
}
