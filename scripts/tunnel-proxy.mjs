// One address for the whole app, so it can be shared through a tunnel (e.g. Cloudflare):
//   /api, /socket.io (live updates), /uploads  →  backend  (localhost:4000)
//   everything else                            →  website  (localhost:3000, incl. its dev websocket)
// Usage: node scripts/tunnel-proxy.mjs   (PORT=8080 by default)
import http from 'node:http';
import net from 'node:net';

const PORT = Number(process.env.PORT ?? 8080);
const API = { host: '127.0.0.1', port: Number(process.env.API_PORT ?? 4000) };
const WEB = { host: '127.0.0.1', port: Number(process.env.WEB_PORT ?? 3000) };
const target = (url = '/') => (/^\/(api|socket\.io|uploads)(\/|\?|$)/.test(url) ? API : WEB);
const forwarded = (req) => ({
  ...req.headers,
  'x-forwarded-for': req.headers['cf-connecting-ip'] ?? req.socket.remoteAddress ?? '',
  'x-forwarded-proto': req.headers['x-forwarded-proto'] ?? 'http',
  'x-forwarded-host': req.headers.host ?? '',
});

const server = http.createServer((req, res) => {
  const t = target(req.url);
  const up = http.request({ ...t, method: req.method, path: req.url, headers: forwarded(req) }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
    res.end(`${t === API ? 'Backend' : 'Website'} is not running on port ${t.port}.`);
  });
  req.pipe(up);
});

// WebSockets (live updates, Next.js dev reload): replay the upgrade request and pipe both ways.
server.on('upgrade', (req, socket, head) => {
  const t = target(req.url);
  const up = net.connect(t.port, t.host, () => {
    const headers = Object.entries(forwarded(req)).map(([k, v]) => `${k}: ${v}`).join('\r\n');
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n${headers}\r\n\r\n`);
    if (head?.length) up.write(head);
    up.pipe(socket).pipe(up);
  });
  const close = () => {
    socket.destroy();
    up.destroy();
  };
  up.on('error', close);
  socket.on('error', close);
});

server.listen(PORT, () => console.log(`HAAS proxy on http://localhost:${PORT} → API :${API.port}, web :${WEB.port}`));
