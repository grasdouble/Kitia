import { readBody, sendJson } from '../dashboard/http.js';

const prefix = '/api/terminal/';
const largest = 1000;

const isLength = (value) => Number.isInteger(value) && value > 0 && value <= largest;

function sizeOf({ columns, rows }) {
  if (!isLength(columns) || !isLength(rows)) throw new Error('Invalid terminal size.');
  return { columns, rows };
}

const isKey = (value) => typeof value === 'string' && value !== '';

function keysOf({ keys }) {
  if (!Array.isArray(keys) || !keys.length || !keys.every(isKey)) throw new Error('Invalid terminal input.');
  return keys;
}

function answer(response, accepted) {
  if (accepted) response.writeHead(204).end();
  else sendJson(response, 409, { error: 'This page does not show the dashboard any more.' });
}

// The requests of the page. The server has already checked their token, host and origin.
export function createTerminalRoute(session) {
  const operations = new Map([
    ['attach', (body, response) => session.attach(sizeOf(body), response) || answer(response, false)],
    ['input', (body, response) => answer(response, session.type(body.viewer, keysOf(body)))],
    ['resize', (body, response) => answer(response, session.resize(body.viewer, sizeOf(body)))],
  ]);
  return {
    accepts: (path) => path.startsWith(prefix),
    async respond(request, response, url) {
      const operation = operations.get(url.pathname.slice(prefix.length));
      if (!operation) return sendJson(response, 404, { error: 'Not found.' });
      if (request.method !== 'POST') return sendJson(response, 405, { error: 'Method not allowed.' });
      operation(JSON.parse((await readBody(request)).toString('utf8')), response);
    },
  };
}
