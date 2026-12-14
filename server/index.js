#!/usr/bin/env node
/**
 * 다빈치코드 3D 서버 — 정적 파일 + WebSocket 멀티플레이 + 교사 대시보드 API.
 *
 *   npm start                      # http://localhost:3000
 *   PORT=8080 npm start            # 포트 변경
 *   TEACHER_PIN=123456 npm start   # 교사 PIN 고정 (생략하면 실행마다 무작위)
 *
 * 같은 와이파이의 학생 기기는 터미널에 표시되는 "같은 네트워크" 주소로 접속한다.
 */
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomInt, timingSafeEqual } from 'node:crypto';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { RoomManager, cleanText } from './rooms.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const TEACHER_PIN = process.env.TEACHER_PIN || String(randomInt(100000, 1000000));

/* ------------------------------ 정적 파일 ------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

// 외부로 내보내도 되는 경로만 허용한다 (소스 외 파일·node_modules·서버 코드는 차단).
const STATIC_DIRS = ['src', 'dist'];
// 그림은 화면에 쓰는 하위 폴더만 공개한다 (assets/source 의 원본 시트는 제외)
const STATIC_ASSET_DIRS = ['characters', 'background'];
const STATIC_FILES = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/vendor/three.min.js', 'node_modules/three/build/three.min.js']
]);

function resolveStatic(urlPath) {
  let p;
  try {
    p = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (p.includes('\0') || p.includes('..')) return null;
  if (STATIC_FILES.has(p)) return path.join(ROOT, STATIC_FILES.get(p));
  const [, top, sub] = p.split('/');
  if (top === 'assets') {
    if (!STATIC_ASSET_DIRS.includes(sub)) return null;
    const full = path.resolve(ROOT, '.' + p);
    return full.startsWith(path.join(ROOT, 'assets', sub) + path.sep) ? full : null;
  }
  if (!STATIC_DIRS.includes(top)) return null;
  const full = path.resolve(ROOT, '.' + p);
  return full.startsWith(path.join(ROOT, top) + path.sep) ? full : null;
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  "img-src 'self' data: blob:",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'"
].join('; ');

const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer'
};

function lanUrls() {
  const urls = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family === 'IPv4' && !ni.internal) urls.push(`http://${ni.address}:${PORT}`);
    }
  }
  return urls;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  if (url.pathname === '/api/info') {
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
    res.end(JSON.stringify({ lan: lanUrls() }));
    return;
  }

  if (url.pathname === '/api/qr') {
    const text = url.searchParams.get('text') || '';
    if (!/^https?:\/\//.test(text) || text.length > 300) {
      res.writeHead(400, SECURITY_HEADERS).end('bad request');
      return;
    }
    try {
      const svg = await QRCode.toString(text, { type: 'svg', margin: 1, width: 220 });
      res.writeHead(200, { 'Content-Type': MIME['.svg'], 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
      res.end(svg);
    } catch {
      res.writeHead(500, SECURITY_HEADERS).end('qr error');
    }
    return;
  }

  if (url.pathname === '/favicon.ico') {
    res.writeHead(204).end();
    return;
  }

  const file = resolveStatic(url.pathname);
  if (!file) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS }).end('Not found');
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS }).end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      ...SECURITY_HEADERS
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
});

/* ------------------------------ WebSocket ------------------------------ */

const manager = new RoomManager();

const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 8 * 1024,
  // 다른 사이트에서 몰래 접속하는 것(CSWSH)을 막는다.
  verifyClient: ({ origin, req }) => {
    if (!origin) return true; // 브라우저가 아닌 클라이언트(테스트 등)
    try {
      return new URL(origin).host === req.headers.host;
    } catch {
      return false;
    }
  }
});

const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
const sendError = (ws, error) => send(ws, { t: 'error', error });

function pinMatches(input) {
  const a = Buffer.from(String(input ?? ''));
  const b = Buffer.from(TEACHER_PIN);
  return a.length === b.length && timingSafeEqual(a, b);
}

wss.on('connection', (ws) => {
  const ctx = { isTeacher: false, room: null, member: null, authFails: 0, burst: 0, alive: true };
  const burstTimer = setInterval(() => (ctx.burst = 0), 1000);

  ws.on('pong', () => (ctx.alive = true));

  ws.on('message', (raw) => {
    if (++ctx.burst > 60) {
      ws.close(1008, 'rate limit');
      return;
    }
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return sendError(ws, '잘못된 메시지입니다.');
    }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return sendError(ws, '잘못된 메시지입니다.');

    switch (msg.t) {
      /* -------------------------- 교사 -------------------------- */
      case 'teacher_auth': {
        if (ctx.authFails >= 5) {
          ws.close(1008, 'too many attempts');
          return;
        }
        if (!pinMatches(msg.pin)) {
          ctx.authFails++;
          return send(ws, { t: 'teacher_denied', error: 'PIN이 올바르지 않습니다.' });
        }
        ctx.isTeacher = true;
        manager.teachers.add(ws);
        send(ws, { t: 'teacher_ok' });
        send(ws, { t: 'rooms', rooms: manager.summaries() });
        return;
      }
      case 'room_create':
      case 'room_delete':
      case 'room_pause':
      case 'pause_all':
      case 'announce': {
        if (!ctx.isTeacher) return sendError(ws, '교사 인증이 필요합니다.');
        if (msg.t === 'room_create') {
          manager.create({
            name: msg.name,
            maxPlayers: msg.maxPlayers,
            includeJoker: msg.includeJoker !== false,
            fillBots: Boolean(msg.fillBots)
          });
        } else if (msg.t === 'room_delete') {
          manager.delete(msg.code);
        } else if (msg.t === 'room_pause') {
          manager.get(msg.code)?.setPaused(Boolean(msg.paused));
        } else if (msg.t === 'pause_all') {
          manager.setAllPaused(Boolean(msg.paused));
        } else {
          const text = cleanText(msg.text, 120);
          if (text) manager.announce(msg.target === 'ALL' ? 'ALL' : String(msg.target), text);
        }
        return;
      }

      /* -------------------------- 학생 -------------------------- */
      case 'join': {
        if (ctx.room) return sendError(ws, '이미 방에 들어가 있습니다.');
        const room = manager.get(msg.code);
        if (!room) return send(ws, { t: 'join_failed', error: '존재하지 않는 방 코드입니다.' });
        const result = room.join({ name: msg.name, token: typeof msg.token === 'string' ? msg.token : null, ws });
        if (!result.ok) return send(ws, { t: 'join_failed', error: result.error });
        ctx.room = room;
        ctx.member = result.member;
        send(ws, { t: 'joined', code: room.code, token: result.member.token, name: result.member.name, reconnect: result.reconnect });
        room.sendInitial(result.member);
        return;
      }
      case 'avatar': {
        if (!ctx.room || ctx.member.ws !== ws) return;
        const error = ctx.room.setAvatar(ctx.member, msg.avatar);
        if (error) sendError(ws, error);
        return;
      }
      case 'start': {
        if (!ctx.room) return;
        const error = ctx.room.start(ctx.member);
        if (error) sendError(ws, error);
        return;
      }
      case 'act': {
        if (!ctx.room || ctx.member.ws !== ws) return;
        if (!msg.action || typeof msg.action !== 'object') return sendError(ws, '잘못된 행동입니다.');
        const error = ctx.room.act(ctx.member, msg.action);
        if (error) send(ws, { t: 'rejected', error });
        return;
      }
      case 'rematch': {
        if (ctx.room && ctx.member.ws === ws) ctx.room.rematch(ctx.member);
        return;
      }
      case 'leave': {
        if (ctx.room) {
          ctx.room.leave(ctx.member);
          ctx.room = null;
          ctx.member = null;
        }
        return;
      }
      default:
        return sendError(ws, '알 수 없는 메시지입니다.');
    }
  });

  ws.on('close', () => {
    clearInterval(burstTimer);
    manager.teachers.delete(ws);
    if (ctx.room) ctx.room.disconnect(ctx.member, ws);
  });
  ws.on('error', () => {});

  ws._ctx = ctx;
});

// 끊어진 연결 정리 (하트비트)
const heartbeat = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws._ctx && !ws._ctx.alive) return ws.terminate();
    if (ws._ctx) ws._ctx.alive = false;
    ws.ping();
  });
}, 30000);
heartbeat.unref();

/* ------------------------------ 시작/종료 ------------------------------ */

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n포트 ${PORT}이(가) 이미 사용 중입니다. 다른 포트로 실행하세요:  PORT=3001 npm start\n`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const lan = lanUrls();
  console.log('\n  다빈치코드 3D 서버가 시작되었습니다\n');
  console.log(`  이 컴퓨터        http://localhost:${PORT}`);
  lan.forEach((u) => console.log(`  같은 네트워크    ${u}`));
  console.log(`\n  교사 PIN         ${TEACHER_PIN}${process.env.TEACHER_PIN ? '' : '   (실행할 때마다 바뀝니다. 고정: TEACHER_PIN=숫자 npm start)'}`);
  console.log('  종료             Ctrl + C\n');
});

function shutdown() {
  console.log('\n서버를 종료합니다...');
  clearInterval(heartbeat);
  manager.close();
  wss.clients.forEach((ws) => ws.close(1001, 'server shutdown'));
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
