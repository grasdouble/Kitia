import { appendFile } from 'node:fs/promises';
import { createServer } from 'node:http';

import { createContributionRoute } from '../index.js';

const [directory, repository, base, submissionLog] = process.argv.slice(2);
const route = createContributionRoute({
  runGithubCommand: async (args) => {
    await appendFile(submissionLog, `${args.join(' ')}\\n`);
    return { stdout: args[0] === 'pr' ? 'https://github.com/acme/repo/pull/42' : '', stderr: '' };
  },
  resolveRequest: async () => ({
    directory,
    repository,
    repositoryName: 'acme/repo',
    baseBranch: 'main',
    base,
  }),
});

const server = createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = chunks.length ? Buffer.concat(chunks).toString('utf8') : undefined;
  const result = await route(
    new Request(`http://${request.headers.host}${request.url}`, {
      method: request.method,
      ...(request.headers['content-type'] ? { headers: { 'content-type': request.headers['content-type'] } } : {}),
      ...(body === undefined ? {} : { body }),
    }),
  );
  response.writeHead(result.status, Object.fromEntries(result.headers));
  response.end(await result.text());
});

server.listen(0, '127.0.0.1', () => {
  process.stdout.write(`READY ${server.address().port}\n`);
});

process.once('SIGTERM', () => server.close(() => process.exit(0)));
