// A small local server: `npm start`, or imported by the browser tests
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = fileURLToPath(new URL('../app/', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.gz': 'application/gzip', '.webmanifest': 'application/manifest+json',
};

// The live site's extra headers, so the tests run under the same rules: a path, then its headers
const RULES = [];
for (const text of (await readFile(resolve(APP, '_headers'), 'utf8')).split(/\r?\n/)) {
  if (!text.trim() || text.startsWith('#')) continue;
  if (!text.startsWith(' ')) { RULES.push({ path: text.trim(), headers: [] }); continue; }
  const at = text.indexOf(':');
  RULES.at(-1).headers.push([text.slice(0, at).trim(), text.slice(at + 1).trim()]);
}

export function serve(port = 0) {
  const server = createServer(async (req, res) => {
    try {
      const asked = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).slice(1) || 'index.html';
      const path = asked === 'leopard' ? 'leopard.html' : asked;   // Netlify leaves the .html off as well
      const file = resolve(APP, path);
      // A crafted path can't reach anything outside the folder
      if (!file.startsWith(resolve(APP) + sep)) throw new Error('Outside the folder');
      const body = await readFile(file);
      for (const [name, value] of RULES.filter(rule => rule.path === '/*' || rule.path === `/${path}`).flatMap(rule => rule.headers)) res.appendHeader(name, value);
      res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'text/plain', 'Cache-Control': 'no-store' }).end(body);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
  return new Promise(done => server.listen(port, '127.0.0.1', () => {
    done({ url: `http://localhost:${server.address().port}/`, close: () => { server.close(); server.closeAllConnections(); } });
  }));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await serve(Number(process.env.PORT) || 8080);
  console.log(`Running at ${url}  (Ctrl+C to stop)`);
}
