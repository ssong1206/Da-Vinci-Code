import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 3900 + Math.floor(Math.random() * 90);
const PIN = '424242';
const BASE = `http://127.0.0.1:${PORT}`;

let child;

/** 서버가 보내는 메시지를 큐에 쌓고, 조건에 맞는 메시지를 기다리는 테스트용 클라이언트 */
class Client {
  constructor() {
    this.messages = [];
    this.waiters = [];
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    this.ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      this.messages.push(msg);
      this.waiters = this.waiters.filter((w) => !w.try(msg));
    });
    this.opened = new Promise((resolve, reject) => {
      this.ws.once('open', resolve);
      this.ws.once('error', reject);
    });
  }

  send(msg) {
    this.ws.send(JSON.stringify(msg));
  }

  /** 이미 받은 것 중 최신 → 없으면 새로 올 때까지 기다린다 */
  waitFor(predicate, ms = 4000) {
    const hit = [...this.messages].reverse().find(predicate);
    if (hit) return Promise.resolve(hit);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`시간 초과. 받은 메시지: ${JSON.stringify(this.messages.map((m) => m.t))}`)), ms);
      this.waiters.push({
        try: (msg) => {
          if (!predicate(msg)) return false;
          clearTimeout(timer);
          resolve(msg);
          return true;
        }
      });
    });
  }

  /** 지금까지 받은 메시지를 비우고, 이후에 오는 것만 본다 */
  clear() {
    this.messages = [];
  }

  close() {
    this.ws.close();
  }
}

async function connect() {
  const c = new Client();
  await c.opened;
  return c;
}

async function teacher() {
  const t = await connect();
  t.send({ t: 'teacher_auth', pin: PIN });
  await t.waitFor((m) => m.t === 'teacher_ok');
  return t;
}

async function createRoom(t, opts = {}) {
  t.send({ t: 'room_create', name: '1모둠', maxPlayers: 2, includeJoker: false, ...opts });
  const msg = await t.waitFor((m) => m.t === 'rooms' && m.rooms.length > 0 && m.rooms.some((r) => r.name === (opts.name || '1모둠') && !t.seen?.has(r.code)));
  const room = msg.rooms.find((r) => r.name === (opts.name || '1모둠') && !t.seen?.has(r.code));
  (t.seen ??= new Set()).add(room.code);
  return room.code;
}

async function student(code, name) {
  const c = await connect();
  c.send({ t: 'join', code, name });
  const joined = await c.waitFor((m) => m.t === 'joined' || m.t === 'join_failed');
  return { c, joined };
}

before(async () => {
  child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), TEACHER_PIN: PIN, HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('서버가 시작되지 않았습니다.')), 8000);
    child.stdout.on('data', (d) => {
      if (d.toString().includes('시작되었습니다')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on('data', (d) => reject(new Error(d.toString())));
  });
});

after(() => {
  child?.kill('SIGTERM');
});

describe('정적 파일 서버', () => {
  it('허용된 경로는 서빙한다', async () => {
    assert.equal((await fetch(`${BASE}/src/shared/engine.js`)).status, 200);
    assert.equal((await fetch(`${BASE}/vendor/three.min.js`)).status, 200);
  });

  it('화면에 쓰는 그림은 서빙하고 .webp는 이미지로 내려준다', async () => {
    const res = await fetch(`${BASE}/assets/characters/bulldog/idle.webp`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/webp');
    assert.equal((await fetch(`${BASE}/assets/background/tavern.webp`)).status, 200);
  });

  it('assets 안이라도 원본 시트(assets/source)와 알 수 없는 폴더는 404', async () => {
    for (const p of ['/assets/source/bulldog/pose-sheet.webp', '/assets/', '/assets', '/assets/characters/../source/bulldog/pose-sheet.webp', '/assets/characters/%2e%2e/source/bulldog/pose-sheet.webp']) {
      assert.equal((await fetch(`${BASE}${p}`)).status, 404, p);
    }
  });

  it('서버 코드, package.json, node_modules, 경로 탈출은 404', async () => {
    for (const p of ['/server/index.js', '/package.json', '/node_modules/ws/package.json', '/src/../package.json', '/%2e%2e/package.json', '/src/%2e%2e/package.json', '/tests/unit/engine/engine.test.js']) {
      const res = await fetch(`${BASE}${p}`);
      assert.equal(res.status, 404, `${p} → ${res.status}`);
    }
  });

  it('보안 헤더(CSP, nosniff)를 붙인다', async () => {
    const res = await fetch(`${BASE}/src/shared/engine.js`);
    assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  });

  it('QR API는 http(s) 주소만 SVG로 만들어 준다', async () => {
    const ok = await fetch(`${BASE}/api/qr?text=${encodeURIComponent('http://192.168.0.2:3000/?room=ABC234')}`);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get('content-type'), /svg/);
    assert.equal((await fetch(`${BASE}/api/qr?text=${encodeURIComponent('javascript:alert(1)')}`)).status, 400);
  });
});

describe('교사 인증', () => {
  it('틀린 PIN은 거부하고, 인증 전에는 방을 만들 수 없다', async () => {
    const c = await connect();
    c.send({ t: 'room_create', name: 'x' });
    await c.waitFor((m) => m.t === 'error');
    c.send({ t: 'teacher_auth', pin: '000000' });
    await c.waitFor((m) => m.t === 'teacher_denied');
    c.close();
  });

  it('맞는 PIN이면 방 목록을 받고 방을 만들 수 있다', async () => {
    const t = await teacher();
    const code = await createRoom(t, { name: '인증확인' });
    assert.match(code, /^[A-Z2-9]{6}$/);
    t.close();
  });
});

describe('멀티플레이 방', () => {
  it('두 학생이 입장해 시작하면 각자 자기 시야만 받고, 남의 숨겨진 숫자는 null이다', async () => {
    const t = await teacher();
    const code = await createRoom(t, { name: '시야확인' });
    const a = await student(code, '가');
    const b = await student(code, '나');
    assert.equal(a.joined.t, 'joined');

    // 방장이 아닌 사람은 시작할 수 없다
    b.c.send({ t: 'start' });
    await b.c.waitFor((m) => m.t === 'error');
    a.c.send({ t: 'start' });
    const sa = await a.c.waitFor((m) => m.t === 'state');
    const sb = await b.c.waitFor((m) => m.t === 'state');
    assert.equal(sa.view.mySeat, 0);
    assert.equal(sb.view.mySeat, 1);
    assert.equal(sa.view.phase, 'SETUP');

    // 초기 패: 가=검정 2·흰색 2, 나=검정 4
    a.c.send({ t: 'act', action: { type: 'chooseInitial', blackCount: 2 } });
    b.c.send({ t: 'act', action: { type: 'chooseInitial', blackCount: 4 } });
    const va = (await a.c.waitFor((m) => m.t === 'state' && m.view.players[1].hand.length === 4 && m.view.players[0].hand.length === 4)).view;
    assert.equal(va.players[0].hand.filter((x) => x.color === 'black').length, 2);
    assert.equal(va.players[1].hand.every((x) => x.color === 'black'), true, '상대가 고른 색은 공개 정보');
    assert.ok(va.players[0].hand.every((x) => x.value !== null), '내 타일은 보인다');
    assert.ok(va.players[1].hand.every((x) => x.value === null), '남의 타일 숫자는 오지 않는다');
    assert.equal(JSON.stringify(va).includes('"decks"'), false);

    t.close();
    a.c.close();
    b.c.close();
  });

  it('고른 동물 캐릭터가 대기실과 시야에 실리고, 모르는 캐릭터는 거부된다', async () => {
    const t = await teacher();
    const code = await createRoom(t, { name: '동물모둠', maxPlayers: 2 });
    const a = await student(code, '가');
    const b = await student(code, '나');

    b.c.send({ t: 'avatar', avatar: 'bulldog' });
    const lobby = await a.c.waitFor((m) => m.t === 'lobby' && m.room.members.some((x) => x.avatar === 'bulldog'));
    assert.deepEqual(lobby.room.members.map((x) => x.avatar), [null, 'bulldog']);

    a.c.send({ t: 'avatar', avatar: 'dragon' });
    const err = await a.c.waitFor((m) => m.t === 'error' || m.t === 'rejected');
    assert.match(err.error, /캐릭터/);

    a.c.send({ t: 'start' });
    const state = await a.c.waitFor((m) => m.t === 'state');
    // 고른 사람은 그대로, 안 고른 사람은 아직 안 쓰인 캐릭터를 받아 서로 겹치지 않는다
    assert.equal(state.view.players[1].avatar, 'bulldog');
    assert.ok(state.view.players[0].avatar && state.view.players[0].avatar !== 'bulldog');
    a.c.close();
    b.c.close();
    t.close();
  });

  it('정원이 차거나 시작된 방에는 새로 들어올 수 없고, 없는 방은 실패한다', async () => {
    const t = await teacher();
    const code = await createRoom(t, { name: '정원확인' });
    const a = await student(code, '가');
    await student(code, '나');
    const c = await student(code, '다');
    assert.equal(c.joined.t, 'join_failed');
    assert.match(c.joined.error, /가득/);
    const none = await student('ZZZZZZ', '라');
    assert.equal(none.joined.t, 'join_failed');
    t.close();
    a.c.close();
  });

  it('선생님이 일시정지하면 행동이 거부되고, 재개하면 다시 가능하다', async () => {
    const t = await teacher();
    const code = await createRoom(t, { name: '정지확인' });
    const a = await student(code, '가');
    const b = await student(code, '나');
    a.c.send({ t: 'start' });
    await a.c.waitFor((m) => m.t === 'state');

    t.send({ t: 'room_pause', code, paused: true });
    const paused = await a.c.waitFor((m) => m.t === 'state' && m.paused === true);
    assert.equal(paused.paused, true);
    a.c.clear();
    a.c.send({ t: 'act', action: { type: 'chooseInitial', blackCount: 2 } });
    const rejected = await a.c.waitFor((m) => m.t === 'rejected');
    assert.match(rejected.error, /일시정지/);

    t.send({ t: 'room_pause', code, paused: false });
    await a.c.waitFor((m) => m.t === 'state' && m.paused === false);
    a.c.clear();
    a.c.send({ t: 'act', action: { type: 'chooseInitial', blackCount: 2 } });
    await a.c.waitFor((m) => m.t === 'state' && m.view.players[0].hand.length === 4);

    t.close();
    a.c.close();
    b.c.close();
  });

  it('공지는 방 참가자에게만 전달된다', async () => {
    const t = await teacher();
    const code1 = await createRoom(t, { name: '공지방1' });
    const code2 = await createRoom(t, { name: '공지방2' });
    const a = await student(code1, '가');
    const b = await student(code2, '나');
    t.send({ t: 'announce', target: code1, text: '3분 남았어요' });
    const got = await a.c.waitFor((m) => m.t === 'announce');
    assert.equal(got.text, '3분 남았어요');
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(b.c.messages.some((m) => m.t === 'announce'), false);
    t.close();
    a.c.close();
    b.c.close();
  });

  it('연결이 끊겼다가 토큰으로 다시 들어오면 같은 좌석으로 복귀한다', async () => {
    const t = await teacher();
    const code = await createRoom(t, { name: '재접속' });
    const a = await student(code, '가');
    const b = await student(code, '나');
    a.c.send({ t: 'start' });
    await a.c.waitFor((m) => m.t === 'state');

    a.c.close();
    const away = await b.c.waitFor((m) => m.t === 'state' && m.view.players[0].away === true);
    assert.equal(away.view.players[0].away, true, '끊긴 자리는 봇이 대신 둔다 (away)');

    const again = await connect();
    again.send({ t: 'join', code, name: '가', token: a.joined.token });
    const joined = await again.waitFor((m) => m.t === 'joined');
    assert.equal(joined.reconnect, true);
    const st = await again.waitFor((m) => m.t === 'state');
    assert.equal(st.view.mySeat, 0);
    assert.equal(st.view.players[0].away, false);

    t.close();
    again.close();
    b.c.close();
  });

  it('혼자 시작하면 봇 1명이 함께 들어온다', async () => {
    const t = await teacher();
    const code = await createRoom(t, { name: '혼자' });
    const a = await student(code, '가');
    a.c.send({ t: 'start' });
    const st = await a.c.waitFor((m) => m.t === 'state');
    assert.equal(st.view.players.length, 2);
    assert.equal(st.view.players[1].isAI, true);
    t.close();
    a.c.close();
  });

  it('이름은 길이가 제한되고 같은 이름은 번호가 붙는다', async () => {
    const t = await teacher();
    const code = await createRoom(t, { name: '이름확인', maxPlayers: 3 });
    const a = await student(code, '가나다라마바사아자차카타파하');
    const b = await student(code, '가나다라마바사아자차카타파하');
    assert.equal(a.joined.name.length <= 10, true);
    assert.notEqual(a.joined.name, b.joined.name);
    t.close();
    a.c.close();
    b.c.close();
  });

  it('다른 사이트(Origin)에서의 WebSocket 접속은 거부한다', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { Origin: 'http://evil.example' } });
    const result = await new Promise((resolve) => {
      ws.once('open', () => resolve('open'));
      ws.once('error', () => resolve('rejected'));
      ws.once('unexpected-response', () => resolve('rejected'));
    });
    assert.equal(result, 'rejected');
  });
});
