// Runs the service on this computer for trying it out: npm start
// Uses the same Worker code as Cloudflare, with a local SQLite file standing in for D1.
import http from 'node:http';
import worker from '../../src/worker.js';
import { makeD1 } from './d1.js';

const port = Number(process.env.PORT || 8787);
const env = { DB: makeD1(process.env.DB_FILE || ':memory:') };
for (const name of ['DEMO_PASSCODE', 'OWNER_PASSCODE', 'DVLA_TEST_KEY', 'DVLA_API_KEY', 'DVLA_MODE']) {
  if (process.env[name]) env[name] = process.env[name];
}

http
  .createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const init = { method: req.method, headers: req.headers };
    if (chunks.length) init.body = Buffer.concat(chunks);
    const response = await worker.fetch(new Request(`http://${req.headers.host}${req.url}`, init), env, {});
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  })
  .listen(port, () => console.log(`MOT Reminders demo running at http://localhost:${port}`));
