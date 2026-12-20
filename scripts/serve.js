#!/usr/bin/env node
/* 로컬 정적 서버 — 외부 의존성 없음(Node 18+).
   - public/ 폴더를 그대로 서빙한다.
   - /env.js: .env(또는 셸 환경변수) 중 '공개 가능한 값'만 골라 window.SETTOP_ENV로 내려준다.
     비밀 값은 절대 여기에 추가하지 않는다(브라우저에 그대로 노출됨). */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PUB = path.join(ROOT, 'public');

/* .env 로더 — 이미 설정된 환경변수가 우선 */
(function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    const v = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
})(path.join(ROOT, '.env'));

const PORT = Number(process.env.PORT) || 5174;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_ENV = {
  API_BASE: process.env.SETTOP_API_BASE || '',
  MOCK: (process.env.SETTOP_MOCK || 'true').toLowerCase() !== 'false',
};

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch { res.writeHead(400).end(); return; }

  if (pathname === '/env.js') {
    res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-store' });
    res.end(`window.SETTOP_ENV=${JSON.stringify(PUBLIC_ENV)};\n`);
    return;
  }

  let file = path.normalize(path.join(PUB, pathname));
  if (file !== PUB && !file.startsWith(PUB + path.sep)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Syncsign 셋탑 앱: http://${HOST}:${PORT}  (mock=${PUBLIC_ENV.MOCK})`);
});
