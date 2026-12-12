import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { skill } from './pins.mjs';

const [site, variant] = process.argv.slice(2);
const caller = 'http://127.0.0.1:43170';
const publisher = 'http://127.0.0.1:43171';
const address = { caller, publisher }[site];
if (![caller, publisher].includes(address)) throw Error('Expected caller or publisher');
if (site === 'publisher' && !['baseline', 'normal', 'equivalent', 'shifted'].includes(variant))
  throw Error('Unknown fixture');

const types = { '.html': 'text/html', '.json': 'application/json', '.js': 'text/javascript', '.mjs': 'text/javascript' };
const log = record => process.send?.(record);
// IPC is ordered. A marker separates checker requests from browser traffic.
process.on('message', message => {
  if (message === 'flush') log({ flushed: true });
});

// A scripted chat-completions transport for the two front agents. No fixture values,
// expected times or verdicts enter this function. Only select tools offered by the engine.
function reply({ messages, tools }) {
  const last = messages.at(-1);
  if (last.role === 'tool') {
    let content = last.content;
    const envelope = JSON.parse(content);
    if (envelope.cruse && typeof envelope.text === 'string') content = envelope.text;
    log({ toolResult: last.content });
    return { content };
  }
  const { action, args } = JSON.parse(last.content);
  if (action !== 'get_deadline' || args.eventId !== 'orchid-17') throw Error('Unexpected request');
  const names = tools.map(tool => tool.function.name);
  const name = names.includes('events') ? 'events' : 'website_' + action;
  if (!names.includes(name)) throw Error('Missing tool ' + name + ' in ' + names);
  const input = name === 'events' ? { request: last.content } : args;
  log({ tool: name, input });
  return { tool_calls: [{ type: 'function', index: 0, id: 'call_' + name,
    function: { name, arguments: JSON.stringify(input) } }] };
}

async function router(req, res) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 128000) throw Error('Request too large');
  }
  const delta = reply(JSON.parse(body));
  const completion = { model: 'local-script', choices: [{ index: 0, delta,
    finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }] };
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  res.end('data: ' + JSON.stringify(completion) + '\n\ndata: [DONE]\n\n');
}

async function serve(req, res) {
  const path = req.url === '/' ? '/index.html' : req.url;
  res.setHeader('Cache-Control', 'no-store');
  if (req.headers.host !== new URL(address).host) return res.writeHead(403).end();
  if (site === 'caller' && req.method === 'POST' && path === '/v1/chat/completions' &&
      req.headers.origin === caller) return router(req, res);
  const type = types[extname(path)];
  if (req.method !== 'GET' || !type || !/^\/[\w./-]+$/.test(path) || path.includes('..'))
    return res.writeHead(404).end();
  let file = path.startsWith('/runtime/') ? join(skill, path) : join(site, path);
  if (site === 'caller' && path === '/contract.json') file = 'contract.json';
  const data = site === 'publisher' && path === '/data/orchid-17.json';
  if (data) file = 'fixtures/' + variant + '.json';
  const bytes = await readFile(file);
  if (site === 'publisher' && !data) res.setHeader('Access-Control-Allow-Origin', caller);
  res.setHeader('Content-Type', type + '; charset=utf-8');
  if (site === 'publisher') {
    log({ path, origin: req.headers.origin ?? null, status: 200,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      ...(data ? { body: bytes.toString(), headers: res.getHeaders() } : {}) });
  }
  res.end(bytes);
}

const server = createServer((req, res) => serve(req, res).catch(error => {
  if (error.code !== 'ENOENT') console.error(error.message);
  res.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
}));
server.listen(Number(new URL(address).port), '127.0.0.1', () => {
  if (process.send) process.send({ ready: address });
  else console.log(address);
});
process.on('disconnect', () => server.close());
