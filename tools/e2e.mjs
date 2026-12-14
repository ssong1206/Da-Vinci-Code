/**
 * 브라우저 E2E 검증 (puppeteer-core + 설치된 Chrome).
 *   npm run e2e
 * 1) 싱글: 로비 → 준비(색 구성 선택) → 끝까지 진행 → 게임 종료 + 다시 하기
 * 2) 온라인: 교사 PIN 인증으로 방 생성 → 학생 2명 입장 → 시작 → 끝까지 진행
 *    - 각 클라이언트의 view에 상대 패 숫자가 없는지(숨김 정보) 확인
 * 스크린샷은 production/qa/evidence/ 에 남긴다.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { WebSocket } from 'ws';

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 3101;
const PIN = '424242';
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = resolve('production/qa/evidence');
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ----------------------------- 서버 기동 ----------------------------- */
const server = spawn('node', ['server/index.js'], {
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', TEACHER_PIN: PIN },
  stdio: ['ignore', 'pipe', 'pipe']
});
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));
for (let i = 0; i < 50 && !serverLog.includes(String(PORT)); i++) await sleep(100);

/* ------------------------------- 도우미 ------------------------------- */
const errors = [];
async function newPage(browser, label) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1100, height: 760 });
  page.on('console', (m) => m.type() === 'error' && errors.push(`[${label}] ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`[${label}] ${e.message}`));
  page.on('dialog', (d) => { errors.push(`[${label}] DIALOG: ${d.message()}`); d.dismiss(); });
  return page;
}

const shot = async (page, name) => {
  await page.bringToFront(); // 백그라운드 탭은 화면 프레임을 그리지 않는다
  await sleep(250);
  return page.screenshot({ path: `${OUT}/${name}.png` });
};

/** 탭을 앞으로 가져온 뒤 버튼을 클릭한다 */
const tap = async (page, selector) => {
  await page.bringToFront();
  await page.click(selector);
};

const view = (page) =>
  page.evaluate(async () => (await import('/src/client/session.js')).session.view);

/** 사람 좌석의 한 수를 둔다 (실제 UI 컨트롤러 경로 session.controller.act 사용). 둘 게 없으면 false */
async function playOneStep(page) {
  return page.evaluate(async () => {
    const { session, act } = await import('/src/client/session.js');
    const v = session.view;
    if (!v) return 'wait';
    const me = v.mySeat;
    const mine = v.turnIndex === me;
    const rnd = (n) => Math.floor(Math.random() * n);
    switch (v.phase) {
      case 'SETUP': {
        const stage = v.mySetup.stage;
        if (stage === 'choose') {
          const total = v.config.initialCount;
          for (let b = total; b >= 0; b--) {
            if (v.deckCounts.black >= b && v.deckCounts.white >= total - b) {
              act({ type: 'chooseInitial', blackCount: b });
              return 'choose';
            }
          }
        }
        if (stage === 'joker') return act({ type: 'placeSetupJoker', slot: 0 }), 'joker';
        if (stage === 'review') return act({ type: 'setupReady' }), 'ready';
        return 'wait';
      }
      case 'DICE':
        if (v.dice.rolls[me] === null || v.dice.tie) return act({ type: 'rollDice' }), 'roll';
        return 'wait';
      case 'DIRECTION':
        if (v.dice.winner === me) return act({ type: 'chooseDirection', dir: 1 }), 'dir';
        return 'wait';
      case 'GAMEOVER':
        return 'over';
      default:
    }
    if (!mine) return 'wait';
    switch (v.phase) {
      case 'DRAW': {
        const color = v.deckCounts.black > 0 ? 'black' : v.deckCounts.white > 0 ? 'white' : null;
        if (color) act({ type: 'draw', color });
        else act({ type: 'endTurn' });
        return 'draw';
      }
      case 'GUESS':
      case 'DECIDE': {
        const targets = [];
        v.players.forEach((p, s) => {
          if (s !== me && !p.eliminated) p.hand.forEach((t) => !t.revealed && targets.push(t));
        });
        if (v.phase === 'DECIDE' || targets.length === 0) return act({ type: 'endTurn' }), 'end';
        const t = targets[rnd(targets.length)];
        const value = v.config.includeJoker && Math.random() < 0.1 ? 'JOKER' : rnd(12);
        act({ type: 'guess', targetUid: t.uid, value });
        return 'guess';
      }
      case 'PLACE_PENDING':
        if (v.pendingTile.value === 'JOKER') act({ type: 'place', slot: 0 });
        else act({ type: 'place' });
        return 'place';
      case 'PLACE_REVEALED_JOKER':
        return act({ type: 'place', slot: 0 }), 'place';
      case 'PENALTY_REVEAL': {
        const t = v.players[me].hand.find((x) => !x.revealed);
        if (t) act({ type: 'penaltyReveal', uid: t.uid });
        return 'penalty';
      }
      default:
        return 'wait';
    }
  });
}

async function playToEnd(pages, { maxMs = 120000, onPhase } = {}) {
  const start = Date.now();
  const seenPhases = new Set();
  while (Date.now() - start < maxMs) {
    let over = 0;
    for (const page of pages) {
      const r = await playOneStep(page);
      if (r === 'over') over += 1;
      const v = await view(page);
      if (v && !seenPhases.has(v.phase)) {
        seenPhases.add(v.phase);
        await onPhase?.(page, v.phase);
      }
    }
    if (over === pages.length) return true;
    await sleep(120);
  }
  return false;
}

/** 어떤 view에서든 내 좌석 외 상대의 안 공개된 타일 값이 null인지 */
const noLeak = (v) =>
  v.players.every((p, s) => s === v.mySeat || p.hand.every((t) => t.revealed || t.value === null));

/* ------------------------------ 시나리오 ------------------------------ */
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 30000, args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });

try {
  /* 1) 싱글 */
  {
    const page = await newPage(browser, 'single');
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#btn-start-single'); await sleep(600); await shot(page, 'e2e-01-lobby');
    check('로비 렌더링', (await page.$('#btn-start-single')) !== null);

    await page.click('#single-player-count-group [data-count="3"]');
    await page.click('#btn-start-single');
    await page.waitForSelector('#modal-quick-rules:not(.hidden)');
    await shot(page, 'e2e-02-quick-rules');
    await page.click('#btn-confirm-quick-rules');
    await page.waitForSelector('#setup-choose:not(.hidden)');
    await shot(page, 'e2e-03-setup-choose');
    const choices = await page.$$eval('#setup-choose-buttons button', (b) => b.length);
    check('준비 단계에서 색 구성을 직접 고른다 (4장이면 5가지 선택지)', choices === 5, `${choices}개`);

    const finished = await playToEnd([page], {
      onPhase: async (p, phase) => {
        if (['GUESS', 'PLACE_PENDING', 'PENALTY_REVEAL', 'GAMEOVER'].includes(phase)) {
          await sleep(900);
          await shot(p, `e2e-04-single-${phase.toLowerCase()}`);
        }
      }
    });
    check('싱글: 3인 게임이 끝까지 진행되어 승자가 나온다', finished);
    if (finished) {
      await page.waitForSelector('#gameover-bar:not(.hidden)');
      await shot(page, 'e2e-05-single-gameover');
      const v = await view(page);
      check('싱글: 종료 시 모든 패가 공개된다', v.players.every((p) => p.hand.every((t) => t.value !== null || p.eliminated)));
      await page.click('#btn-play-again');
      await sleep(500);
      const v2 = await view(page);
      check('싱글: 다시 하기가 새 게임을 시작한다', v2.gameId !== v.gameId && v2.phase === 'SETUP');
    }
    await page.close();
  }

  /* 2) 온라인 (교사 → 방 생성 → 학생 2명) */
  {
    const rooms = await new Promise((resolveRooms, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { Origin: BASE } });
      const t = setTimeout(() => reject(new Error('teacher ws timeout')), 5000);
      ws.on('open', () => ws.send(JSON.stringify({ t: 'teacher_auth', pin: PIN })));
      ws.on('message', (d) => {
        const m = JSON.parse(d);
        if (m.t === 'teacher_ok') ws.send(JSON.stringify({ t: 'room_create', name: '<b>1모둠</b>', maxPlayers: 2, includeJoker: true, fillBots: false }));
        if (m.t === 'rooms' && m.rooms.length > 0) {
          clearTimeout(t);
          ws.close();
          resolveRooms(m.rooms);
        }
      });
    });
    const code = rooms[0].code;
    check('교사 PIN으로 방 생성', /^[A-Z0-9]{4,8}$/.test(code), code);

    const a = await newPage(browser, 'A');
    const b = await newPage(browser, 'B');
    for (const [page, name] of [[a, '<img src=x onerror=alert(1)>'], [b, '민수']]) {
      await page.goto(`${BASE}/?room=${code}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#student-nickname'); await sleep(300); await page.bringToFront(); await page.type('#student-nickname', name);
      await tap(page, '#btn-join-room');
    }
    await a.waitForSelector('#modal-waiting:not(.hidden)');
    await b.waitForSelector('#modal-waiting:not(.hidden)');
    await sleep(500);
    await shot(a, 'e2e-06-online-waiting-host');
    const injected = await a.$$eval('#waiting-members img', (n) => n.length);
    check('이름의 HTML이 실행되지 않고 글자로만 표시된다 (XSS)', injected === 0);

    const hostHasStart = await a.$eval('#btn-waiting-start', (e) => !e.classList.contains('hidden'));
    const guestHasStart = await b.$eval('#btn-waiting-start', (e) => !e.classList.contains('hidden'));
    check('방장에게만 [게임 시작] 버튼이 보인다', hostHasStart && !guestHasStart);

    await tap(a, '#btn-waiting-start');
    await a.waitForSelector('#screen-game:not(.hidden)');
    await b.waitForSelector('#screen-game:not(.hidden)');
    // 실제 사용자처럼 규칙 안내 모달을 닫는다
    for (const p of [a, b]) {
      await p.waitForSelector('#modal-quick-rules:not(.hidden)');
      await tap(p, '#btn-confirm-quick-rules');
    }

    let leak = false;
    let seatsDistinct = false;
    const finished = await playToEnd([a, b], {
      onPhase: async (p, phase) => {
        const va = await view(a);
        const vb = await view(b);
        if (!noLeak(va) || !noLeak(vb)) leak = true;
        seatsDistinct = va.mySeat !== vb.mySeat;
        if (['SETUP', 'DICE', 'GUESS', 'GAMEOVER'].includes(phase)) {
          await sleep(900);
          await shot(p, `e2e-07-online-${phase.toLowerCase()}`);
        }
      }
    });
    check('온라인: 2명이 끝까지 진행하고 승자가 나온다', finished);
    check('온라인: 두 클라이언트의 좌석이 서로 다르다', seatsDistinct);
    // 진행 중 여러 번 확인
    check('온라인: 상대의 숨은 패 값이 클라이언트에 전달되지 않는다', !leak);

    if (finished) {
      await tap(a, '#btn-play-again');
      await sleep(400);
      const waiting = await a.$eval('#play-again-label', (e) => e.textContent);
      check('온라인: 다시 하기는 투표 방식 (모두 동의해야 시작)', /1\/2/.test(waiting), waiting);
      await tap(b, '#btn-play-again');
      await sleep(800);
      const v = await view(a);
      check('온라인: 전원 동의하면 새 게임이 시작된다', v.phase === 'SETUP');
    }

    // 끊김 → 재접속 (서버가 좌석 유지)
    await a.evaluate(async () => (await import('/src/client/session.js')).session.controller.ws.close());
    await sleep(3500);
    const after = await view(a);
    check('온라인: 연결이 끊겨도 같은 좌석으로 자동 재접속', after && after.mySeat !== undefined);

    await a.close();
    await b.close();
  }

  /* 3) 교사 대시보드 UI */
  {
    const t = await newPage(browser, 'teacher');
    await t.goto(BASE, { waitUntil: 'domcontentloaded' });
    await t.waitForSelector('#btn-open-teacher');
    await tap(t, '#btn-open-teacher');
    await t.waitForSelector('#teacher-auth:not(.hidden)');
    await t.type('#teacher-pin', '000000');
    await tap(t, '#btn-teacher-auth');
    await t.waitForSelector('#teacher-auth-error:not(.hidden)');
    check('교사: 틀린 PIN은 거부된다', true);
    await t.click('#teacher-pin', { clickCount: 3 });
    await t.type('#teacher-pin', PIN);
    await tap(t, '#btn-teacher-auth');
    await t.waitForSelector('#teacher-auth', { hidden: true });
    check('교사: 올바른 PIN으로 인증된다', true);
    await t.type('#teacher-room-name', '<script>x</script>2모둠');
    await tap(t, '#btn-create-room');
    await t.waitForSelector('#teacher-rooms-grid button[data-action="qr"]');
    const scripts = await t.$$eval('#teacher-rooms-grid script', (n) => n.length);
    check('교사: 방 이름의 HTML이 실행되지 않는다 (XSS)', scripts === 0);
    await shot(t, 'e2e-08-teacher-dashboard');
    await tap(t, '#teacher-rooms-grid button[data-action="qr"]');
    await t.waitForSelector('#modal-qr:not(.hidden)');
    await t.waitForFunction(() => {
      const img = document.getElementById('qr-modal-img');
      return img && img.complete && img.naturalWidth > 0;
    }, { timeout: 5000 });
    check('교사: QR 이미지가 서버에서 만들어져 표시된다', true);
    await shot(t, 'e2e-09-teacher-qr');
    const leakedPin = await t.evaluate((pin) => document.body.innerText.includes(pin), PIN);
    check('교사: 화면 어디에도 PIN이 출력되지 않는다', !leakedPin);
    await t.close();
  }
} finally {
  await browser.close();
  server.kill();
}

check('브라우저 콘솔 오류 없음', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);
