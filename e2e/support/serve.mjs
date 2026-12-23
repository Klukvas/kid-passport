// Serves the exported web build of the app and passes /v1 to the API, so that both share an origin.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORTS } from '../ports.mjs';

const root = resolve(fileURLToPath(new URL('../dist/mobile', import.meta.url)));
const api = new URL(process.env.API_URL || 'http://127.0.0.1:3001');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function proxy(incoming, outgoing) {
  const upstream = request(
    {
      host: api.hostname,
      port: api.port,
      path: incoming.url,
      method: incoming.method,
      headers: { ...incoming.headers, host: api.host },
    },
    (response) => {
      outgoing.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(outgoing);
    },
  );
  upstream.on('error', () => outgoing.writeHead(502).end());
  incoming.pipe(upstream);
}

export function serveMobile(port = PORTS.mobile) {
  if (!existsSync(join(root, 'index.html'))) {
    throw new Error('Export the app first: node e2e/support/export.mjs');
  }
  const server = createServer((incoming, outgoing) => {
    const path = decodeURIComponent(new URL(incoming.url ?? '/', 'http://local').pathname);
    if (path.startsWith('/v1/')) return proxy(incoming, outgoing);
    let file = join(root, normalize(path));
    // Every unknown path is a client route.
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
      file = join(root, 'index.html');
    }
    outgoing.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    });
    createReadStream(file).pipe(outgoing);
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await serveMobile();
