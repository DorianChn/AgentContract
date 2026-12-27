import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { skill } from '../pins.mjs';

export const cliOrigin = 'http://127.0.0.1:43174';
export const demoOrigin = 'http://127.0.0.1:43172';
export const storeOrigin = 'http://127.0.0.1:43173';
export const variants = ['baseline', 'normal', 'equivalent', 'shifted'];
export const json = data => JSON.stringify(data, null, 2) + '\n';
export const file = path => readFileSync(resolve(import.meta.dirname, '..', path), 'utf8');

export function callerFiles(targets, action) {
  const manifest = JSON.parse(file('caller/agent-manifest.json'));
  const graph = JSON.parse(file('caller/probe.network.json'));
  const description = action === 'get_pickup' ? 'Check a published ticket pickup location.'
    : action === 'demo' ? 'Compare ticket deadlines, prices and pickup locations across releases.'
    : 'Compare read-only releases using explicit price and deadline contracts.';
  manifest.brand = 'AgentContract';
  manifest.networks[0].description = description;
  manifest.llm_router = { base_url: 'browser://mock', mock: true };
  manifest.allowed_peers = [...new Set(targets.map(t => new URL(t).origin))];
  graph.metadata.description = graph.tools[0].function.description = description;
  graph.tools[0].instructions = 'Read only the approved action on the requested networks. Return its original receipts.';
  graph.tools[0].tools = targets;
  const files = new Map([
    ['/agent-manifest.json', json(manifest)], ['/probe.network.json', json(graph)],
    ['/links.json', file('caller/links.json')], ['/index.html', '<!doctype html><title>AgentContract CLI</title>']
  ]);
  for (const path of ['lib/probe.mjs', 'lib/rules.mjs', 'compare.mjs', 'price.mjs'])
    files.set('/' + path, file(path));
  return files;
}

const mime = { '.html': 'text/html', '.json': 'application/json', '.js': 'text/javascript',
  '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

export async function serve(origin, files, { callers = [], peers = [], connect = [], bridgePolicy, onFile } = {}) {
  const host = new URL(origin);
  const server = createServer((req, res) => {
    const path = req.url === '/' ? '/index.html' : req.url;
    if (req.method !== 'GET' || req.headers.host !== host.host) return res.writeHead(403).end();
    let data = files.get(path);
    if (data === undefined && /^\/runtime\/(?:generated\/)?[\w.-]+\.m?js$/.test(path)) {
      try { data = readFileSync(join(skill, path)); } catch { return res.writeHead(404).end(); }
    }
    if (callers.includes(req.headers.origin)) res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    if (data === undefined) return res.writeHead(404).end();
    const headers = { 'Content-Type': mime[extname(path)] + '; charset=utf-8', 'Cache-Control': 'no-store' };
    if (path.endsWith('.html')) {
      const allow = [...new Set(peers.map(t => new URL(t).origin))].join(' ');
      headers['Content-Security-Policy'] = "default-src 'self'; connect-src 'self' " + [allow, ...connect].join(' ') +
        "; frame-src " + (allow || "'none'") + "; frame-ancestors " + (callers.join(' ') || "'none'") +
        "; object-src 'none'; base-uri 'none'; form-action 'none'";
    }
    if (path === '/bridge/action-bridge.html' && bridgePolicy) {
      if (bridgePolicy.value !== undefined) headers['Permissions-Policy'] = bridgePolicy.value;
      if (bridgePolicy.expose) headers['Access-Control-Expose-Headers'] = bridgePolicy.expose;
      if (bridgePolicy.deny) res.removeHeader('Access-Control-Allow-Origin');
    }
    if (onFile) res.once('finish', () => onFile(path, data));
    res.writeHead(200, headers).end(data);
  });
  server.listen(Number(host.port), host.hostname === '[::1]' ? '::1' : '127.0.0.1');
  await once(server, 'listening');
  // Keep the bound listener for the entire run, including when the OS chose its port.
  host.port = String(server.address().port);
  const stop = () => { server.close(); server.closeAllConnections(); };
  stop.origin = host.origin;
  return stop;
}
