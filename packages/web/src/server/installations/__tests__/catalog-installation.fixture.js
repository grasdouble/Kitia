import { createServer } from 'node:http';

import { createStandaloneInstallations } from '@grasdouble/kitia-node-adapters/installations';

import { createInstallationRoute } from '../index.js';

const resource = {
  catalog: 'community',
  kind: 'agent',
  id: 'reviewer',
  name: 'Reviewer',
  sourceRepository: 'example/team',
  sourceRef: 'pinned',
  path: 'agents/reviewer',
  entry: 'reviewer.agent.md',
};
const root = process.argv[2];
const route = createInstallationRoute({
  standalone: createStandaloneInstallations({
    source: {
      async inspect(selected, ref) {
        return {
          ref,
          files: [{ path: `${selected.path}/${selected.entry}`, contents: 'installed from Web catalog' }],
          audit: { complete: true, findings: [] },
        };
      },
    },
  }),
  resourceLookup: {
    async get(id) {
      return id === resource.id ? resource : undefined;
    },
  },
  resolveRoot: (scope) => (scope === 'project' ? root : '/not-the-client-root'),
});

async function handle(request, response) {
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const headers = Object.fromEntries(Object.entries(request.headers).filter(([, value]) => value !== undefined));
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const routed = await route(
      new Request(`http://${request.headers.host}${request.url}`, {
        method: request.method,
        headers,
        body,
      }),
    );
    const responseBody = Buffer.from(await routed.arrayBuffer());
    response.writeHead(routed.status, Object.fromEntries(routed.headers));
    response.end(responseBody);
  } catch (error) {
    response.writeHead(500, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: error.message }));
  }
}

const server = createServer(handle);
server.listen(0, '127.0.0.1', () => {
  process.stdout.write(`READY ${server.address().port}\n`);
});
process.once('SIGTERM', () => server.close(() => process.exit(0)));
