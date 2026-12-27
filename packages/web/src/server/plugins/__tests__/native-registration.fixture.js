import { createServer } from 'node:http';

import { createNativePluginRoute } from '../native.js';

// Serves the native plugin route to a Web client test. The clients keep their registrations and log what changes them;
// `/state` returns that log and the installation requests received.
const { registered = {}, approvals = {} } = JSON.parse(process.argv[2]);
const changes = [];
const requests = [];

const offers = ['claude', 'copilot', 'omp'].map((client) => ({
  kind: 'plugin',
  id: 'tool@acme',
  name: 'Tool',
  client,
  catalog: 'Team',
  marketplace: 'acme',
  sourceRepository: 'https://github.com/acme/plugins',
  sourceRef: 'a'.repeat(40),
  ref: 'a'.repeat(40),
  packagePath: 'plugins/tool',
}));

function nativeClient(client) {
  const markets = registered[client] ? [{ registrationId: 'acme', name: 'acme', source: registered[client] }] : [];
  return {
    listMarketplaces: async () => markets,
    async register(source) {
      changes.push([client, 'register', source]);
      markets.push({ registrationId: 'acme', name: 'acme', source });
    },
    async installPlugin(_id, scope, _source, digest) {
      const approval = client === 'claude' ? approvals[scope] : undefined;
      if (approval && digest !== approval.digest) return { ok: false, approval };
      changes.push([client, 'install', scope]);
      return { ok: true };
    },
  };
}

const route = createNativePluginRoute({
  marketplaceClients: Object.fromEntries(offers.map(({ client }) => [client, nativeClient(client)])),
  workspace: { catalogIndex: { read: async () => ({ resources: offers, unavailable: [], empty: [] }) } },
  sourceInspection: { inspect: async () => ({ audit: { complete: true, findings: [] } }) },
});

async function respond(request) {
  if (request.url === '/state') return Response.json({ changes, requests });
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = chunks.length ? Buffer.concat(chunks).toString() : undefined;
  if (body) requests.push(JSON.parse(body));
  return route(new Request(`http://kitia.local${request.url}`, { method: request.method, body }));
}

const server = createServer(async (request, response) => {
  const result = await respond(request);
  response.writeHead(result.status, { 'content-type': 'application/json' });
  response.end(await result.text());
});
server.listen(0, '127.0.0.1', () => {
  process.stdout.write(`READY ${server.address().port}\n`);
});
process.once('SIGTERM', () => server.close(() => process.exit(0)));
