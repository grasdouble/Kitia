import { appendFile } from 'node:fs/promises';
import { createServer } from 'node:http';

import { createContributionHandlers } from '../index.js';

const [directory, repository, base, submissionLog] = process.argv.slice(2);
const handlers = createContributionHandlers({
  runGithubCommand: async (args) => {
    await appendFile(submissionLog, `${args.join(' ')}\n`);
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
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const result = request.url.endsWith('/preview') ? await handlers.preview(payload) : await handlers.submit(payload);
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(result));
  } catch (error) {
    response.writeHead(500, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: error.message }));
  }
});

server.listen(0, '127.0.0.1', () => {
  process.stdout.write(`READY ${server.address().port}\n`);
});

process.once('SIGTERM', () => server.close(() => process.exit(0)));
