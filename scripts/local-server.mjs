// Serveur local de test : sert dist/ et les fonctions Netlify (stockage dans .local-store).
// Usage : APP_PASSWORD=test npm run local   (après npm run build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

process.env.PM_LOCAL_STORE ||= path.resolve('.local-store');
const routes = {
  '/api/sync': (await import('../netlify/functions/sync.mjs')).default,
  '/api/prices': (await import('../netlify/functions/prices.mjs')).default,
  '/api/history': (await import('../netlify/functions/history.mjs')).default,
  '/api/sealed': (await import('../netlify/functions/sealed.mjs')).default,
  '/api/push': (await import('../netlify/functions/push.mjs')).default,
  '/api/photo': (await import('../netlify/functions/photo.mjs')).default,
  '/api/sealed-prices': (await import('../netlify/functions/sealed-prices.mjs')).default,
  '/api/daily': (await import('../netlify/functions/daily.mjs')).default,
  '/api/cm-link': (await import('../netlify/functions/cm-link.mjs')).default,
  '/api/fr-prices': (await import('../netlify/functions/fr-prices.mjs')).default,
};
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const fn = routes[url.pathname];
  if (fn) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const r = new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) });
    const out = (await fn(r)) || new Response('ok');
    res.writeHead(out.status, Object.fromEntries(out.headers));
    return res.end(Buffer.from(await out.arrayBuffer()));
  }
  let f = path.join('dist', url.pathname);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = 'dist/index.html';
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(process.env.PORT || 8888, () => console.log('PokeMonaca local sur http://localhost:' + (process.env.PORT || 8888)));
