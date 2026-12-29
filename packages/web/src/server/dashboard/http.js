import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';

const loopback = '127.0.0.1';
const bodyLimit = 1024 * 1024;
const headers = {
  'Cache-Control': 'no-store',
  // xterm.js creates its styles, so they are not restricted to the package. Scripts are.
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

export function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function matchesSecret(value, expected) {
  const actual = Buffer.from(value ?? '');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function guardOrigin(request, authority, origin) {
  if (request.headers.host !== authority) return 'Invalid host.';
  if (request.headers.origin !== undefined && request.headers.origin !== origin) return 'Invalid origin.';
  if (request.headers['sec-fetch-site'] !== undefined && request.headers['sec-fetch-site'] !== 'same-origin')
    return 'API requests must come from this session.';
  if (request.method !== 'GET' && request.headers.origin !== origin)
    return 'Write requests must come from this session.';
  return null;
}

export async function readBody(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > bodyLimit) throw new Error('Request exceeds 1 MiB.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

function assetName(path) {
  if (path === '/') return ['index.html', 'text/html; charset=utf-8'];
  const match = /^\/assets\/([\w.-]+\.(js|css))$/.exec(path);
  if (!match) return null;
  return [`assets/${match[1]}`, match[2] === 'css' ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8'];
}

async function serveAsset(response, clientRoot, asset) {
  try {
    const bytes = await readFile(resolve(clientRoot, asset[0]));
    response.writeHead(200, { 'Content-Type': asset[1] });
    response.end(bytes);
  } catch (error) {
    assetError(response, error);
  }
}

function assetError(response, error) {
  if (error.code !== 'ENOENT') throw error;
  sendJson(response, 404, { error: 'Not found.' });
}

function createDispatcher({ clientRoot, routes }) {
  return async function dispatch(request, response, url) {
    const route = routes.find(({ accepts }) => accepts(url.pathname));
    if (route) return route.respond(request, response, url);
    const asset = assetName(url.pathname);
    if (asset && request.method === 'GET') return serveAsset(response, clientRoot, asset);
    sendJson(response, 404, { error: 'Not found.' });
  };
}

function authorize(request, scope, url) {
  if (url.pathname.startsWith('/api/')) {
    const reason = guardOrigin(request, scope.authority, scope.origin);
    if (reason) return { status: 403, error: reason };
    if (!matchesSecret(request.headers.authorization, scope.credentials))
      return { status: 401, error: 'Invalid session.' };
  }
  if (request.headers.host !== scope.authority) return { status: 403, error: 'Invalid host.' };
  return null;
}

function createRequestHandler(scope, dispatch) {
  return async (request, response) => {
    for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
    try {
      const url = new URL(request.url, scope.origin);
      if (url.origin !== scope.origin) return sendJson(response, 403, { error: 'Invalid request URL.' });
      const denied = authorize(request, scope, url);
      if (denied) return sendJson(response, denied.status, { error: denied.error });
      await dispatch(request, response, url);
    } catch (error) {
      requestError(response, error);
    }
  };
}

function requestError(response, error) {
  if (!response.headersSent) sendJson(response, 400, { error: error.message });
  else response.destroy();
}

export async function startDashboardHttp({ clientRoot, routes }) {
  const secret = randomBytes(32).toString('base64url');
  const scope = { credentials: Buffer.from(`Bearer ${secret}`) };
  const dispatch = createDispatcher({ clientRoot, routes });
  const server = createServer(createRequestHandler(scope, dispatch));
  server.requestTimeout = 30_000;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, loopback, () => {
      server.off('error', reject);
      resolve();
    });
  });
  scope.authority = `${loopback}:${server.address().port}`;
  scope.origin = `http://${scope.authority}`;
  return { server, url: `${scope.origin}/#${secret}` };
}
