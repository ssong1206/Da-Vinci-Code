/**
 * 모둠 방(Room)과 방 관리자(RoomManager).
 *
 * 게임 상태는 서버만 가지고 있다. 클라이언트에는 `makeView()`로 만든 "자기 좌석 시야"만 보낸다.
 * 따라서 개발자 도구로 남의 숨겨진 타일을 볼 수 없다.
 */
import { randomBytes } from 'node:crypto';
import { createGame, applyAction, makeView, PHASE } from '../src/shared/engine.js';
import { GameDriver } from '../src/shared/driver.js';
import { assignAvatars, cleanAvatar } from '../src/shared/characters.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BOT_NAMES = ['알파봇', '베타봇', '감마봇'];
const STALE_ROOM_MS = 3 * 60 * 60 * 1000; // 접속자 없이 3시간 지나면 정리

/** 제어문자 제거 + 길이 제한 (HTML 이스케이프는 클라이언트 출력 시점에 한다) */
export function cleanText(value, max, fallback = '') {
  const s = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
  return s || fallback;
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

export class Room {
  constructor(manager, { code, name, maxPlayers, includeJoker, fillBots }) {
    this.manager = manager;
    this.code = code;
    this.name = name;
    this.maxPlayers = maxPlayers;
    this.includeJoker = includeJoker;
    this.fillBots = fillBots;
    this.createdAt = Date.now();
    this.lastActive = Date.now();
    this.members = []; // { token, name, ws, seat, avatar }
    this.game = null;
    this.paused = false;
    this.announcement = null; // { text, ts }
    this.rematchVotes = new Set();
    this.driver = null;
  }

  get status() {
    if (!this.game) return '대기중';
    if (this.paused) return '일시정지';
    if (this.game.phase === PHASE.GAMEOVER) return '종료';
    return '진행중';
  }

  get connectedHumans() {
    return this.members.filter((m) => m.ws && m.seat !== null);
  }

  /* ----------------------------- 입장/퇴장 ----------------------------- */

  /** @returns {{ok:true, member:object, reconnect:boolean} | {ok:false, error:string}} */
  join({ name, token, ws }) {
    this.lastActive = Date.now();
    const existing = token ? this.members.find((m) => m.token === token) : null;
    if (existing) {
      if (existing.ws && existing.ws !== ws) existing.ws.close(4000, 'replaced');
      existing.ws = ws;
      if (this.game && existing.seat !== null) this.game.players[existing.seat].away = false;
      this.#changed();
      return { ok: true, member: existing, reconnect: true };
    }
    if (this.game) return { ok: false, error: '이미 게임이 시작된 방입니다.' };
    if (this.members.length >= this.maxPlayers) return { ok: false, error: '방이 가득 찼습니다.' };

    let finalName = cleanText(name, 10, '학생');
    let n = 2;
    while (this.members.some((m) => m.name === finalName)) finalName = `${cleanText(name, 8, '학생')}${n++}`;

    const member = { token: randomBytes(16).toString('hex'), name: finalName, ws, seat: null, avatar: null };
    this.members.push(member);
    this.#changed();
    return { ok: true, member, reconnect: false };
  }

  /** 소켓이 끊겼을 때. 대기실이면 자리를 비우고, 게임 중이면 봇이 대신 둔다. */
  disconnect(member, ws) {
    if (!member || member.ws !== ws) return;
    member.ws = null;
    this.lastActive = Date.now();
    if (!this.game) {
      this.members = this.members.filter((m) => m !== member);
    } else if (member.seat !== null) {
      this.game.players[member.seat].away = true;
      this.rematchVotes.delete(member);
      this.driver.pump();
    }
    this.#changed();
  }

  /** 사용자가 직접 "나가기" */
  leave(member) {
    if (!member) return;
    const ws = member.ws;
    this.disconnect(member, ws);
  }

  /* ----------------------------- 게임 진행 ----------------------------- */

  /** 대기실에서 동물 캐릭터를 고른다. 오류 문자열 또는 null */
  setAvatar(member, avatar) {
    if (!member || !this.members.includes(member)) return '방에 없는 사용자입니다.';
    if (this.game) return '이미 게임이 시작되어 바꿀 수 없습니다.';
    const clean = cleanAvatar(avatar);
    if (!clean) return '알 수 없는 캐릭터입니다.';
    if (member.avatar !== clean) {
      member.avatar = clean;
      this.#changed();
    }
    return null;
  }

  /** 방장(첫 입장자)만 시작할 수 있다 */
  start(member) {
    if (this.game) return '이미 시작되었습니다.';
    if (this.members[0] !== member) return '방장만 시작할 수 있습니다.';
    this.#newGame();
    return null;
  }

  #newGame() {
    this.driver?.stop();
    const humans = this.members.filter((m) => m.ws);
    this.members = humans.length > 0 ? humans : this.members; // 끊긴 자리는 정리
    // 사람이 1명이면 최소 2인을 맞추려고 봇 1명을 넣고, fillBots면 정원까지 봇으로 채운다.
    const total = Math.max(2, this.fillBots ? this.maxPlayers : this.members.length);
    const botCount = total - this.members.length;

    const avatars = assignAvatars([...this.members.map((m) => m.avatar), ...Array(botCount).fill(null)]);
    const players = [
      ...this.members.map((m, i) => ({ name: m.name, isAI: false, avatar: avatars[i] })),
      ...Array.from({ length: botCount }, (_, i) => ({
        name: BOT_NAMES[i],
        isAI: true,
        avatar: avatars[this.members.length + i]
      }))
    ];
    this.members.forEach((m, i) => {
      m.seat = i;
    });

    this.game = createGame({ players, includeJoker: this.includeJoker, mode: 'multi' });
    this.rematchVotes.clear();
    this.driver = new GameDriver({
      getState: () => this.game,
      onApplied: (events) => {
        this.lastActive = Date.now();
        this.#broadcastState(events);
      }
    });
    this.driver.setPaused(this.paused);
    this.#broadcastState([{ type: 'newGame' }]);
    this.driver.pump();
  }

  /** 플레이어의 행동. 오류 문자열 또는 null */
  act(member, action) {
    if (!this.game || member.seat === null) return '게임이 시작되지 않았습니다.';
    if (this.paused) return '선생님이 게임을 일시정지했습니다.';
    this.lastActive = Date.now();
    const result = applyAction(this.game, member.seat, action);
    if (!result.ok) return result.error;
    this.#broadcastState(result.events);
    this.driver.pump();
    return null;
  }

  /** 다시 하기 투표 — 접속 중인 사람이 모두 누르면 새 게임 */
  rematch(member) {
    if (!this.game || this.game.phase !== PHASE.GAMEOVER || member.seat === null) return;
    this.rematchVotes.add(member);
    const needed = this.connectedHumans;
    if (needed.every((m) => this.rematchVotes.has(m))) {
      this.#newGame();
    } else {
      this.#broadcastState([]);
    }
  }

  /* ------------------------------ 교사 제어 ------------------------------ */

  setPaused(paused) {
    this.paused = Boolean(paused);
    this.driver?.setPaused(this.paused);
    this.#broadcastState([]);
    this.manager.notifyTeachers();
  }

  announce(text) {
    this.announcement = { text, ts: Date.now() };
    this.members.forEach((m) => send(m.ws, { t: 'announce', ...this.announcement }));
  }

  /* ------------------------------ 직렬화 ------------------------------ */

  summary() {
    const g = this.game;
    let current = '-';
    if (g) {
      if (g.phase === PHASE.GAMEOVER) current = `🏆 ${g.players[g.winner].name}`;
      else if ([PHASE.DRAW, PHASE.GUESS, PHASE.DECIDE, PHASE.PLACE_PENDING, PHASE.PLACE_REVEALED_JOKER, PHASE.PENALTY_REVEAL].includes(g.phase)) {
        current = g.players[g.turnIndex].name;
      }
    }
    return {
      code: this.code,
      name: this.name,
      maxPlayers: this.maxPlayers,
      includeJoker: this.includeJoker,
      fillBots: this.fillBots,
      status: this.status,
      paused: this.paused,
      players: g ? g.players.map((p) => p.name) : this.members.map((m) => m.name),
      currentTurnName: current,
      createdAt: this.createdAt
    };
  }

  lobbyInfo() {
    return {
      code: this.code,
      name: this.name,
      maxPlayers: this.maxPlayers,
      includeJoker: this.includeJoker,
      fillBots: this.fillBots,
      members: this.members.map((m, i) => ({ name: m.name, avatar: m.avatar, connected: Boolean(m.ws), host: i === 0 }))
    };
  }

  sendInitial(member) {
    if (this.announcement) send(member.ws, { t: 'announce', ...this.announcement });
    if (this.game) this.#sendState(member, []);
    else send(member.ws, { t: 'lobby', room: this.lobbyInfo(), host: this.members[0] === member });
  }

  #sendState(member, events) {
    send(member.ws, {
      t: 'state',
      view: makeView(this.game, member.seat),
      events,
      paused: this.paused,
      rematch: { votes: this.rematchVotes.size, needed: this.connectedHumans.length }
    });
  }

  #broadcastState(events) {
    this.members.forEach((m) => {
      if (m.seat !== null) this.#sendState(m, events);
    });
    this.manager.notifyTeachers();
  }

  #changed() {
    if (this.game) this.#broadcastState([]);
    else {
      this.members.forEach((m, i) => send(m.ws, { t: 'lobby', room: this.lobbyInfo(), host: i === 0 }));
      this.manager.notifyTeachers();
    }
  }

  destroy() {
    this.driver?.stop();
    this.members.forEach((m) => {
      send(m.ws, { t: 'closed', reason: '선생님이 방을 삭제했습니다.' });
      m.ws?.close(4001, 'room closed');
    });
  }
}

export class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.teachers = new Set(); // 인증된 교사 소켓
    this.sweeper = setInterval(() => this.#sweep(), 10 * 60 * 1000);
    this.sweeper.unref?.();
  }

  create({ name, maxPlayers, includeJoker, fillBots }) {
    let code;
    do {
      code = Array.from({ length: 6 }, () => CODE_CHARS[randomBytes(1)[0] % CODE_CHARS.length]).join('');
    } while (this.rooms.has(code));

    const max = [2, 3, 4].includes(Number(maxPlayers)) ? Number(maxPlayers) : 4;
    const room = new Room(this, {
      code,
      name: cleanText(name, 20, `${this.rooms.size + 1}모둠`),
      maxPlayers: max,
      includeJoker: Boolean(includeJoker),
      fillBots: Boolean(fillBots)
    });
    this.rooms.set(code, room);
    this.notifyTeachers();
    return room;
  }

  get(code) {
    return this.rooms.get(String(code ?? '').toUpperCase()) || null;
  }

  delete(code) {
    const room = this.get(code);
    if (!room) return;
    room.destroy();
    this.rooms.delete(room.code);
    this.notifyTeachers();
  }

  setAllPaused(paused) {
    this.rooms.forEach((r) => r.setPaused(paused));
  }

  announce(target, text) {
    if (target === 'ALL') this.rooms.forEach((r) => r.announce(text));
    else this.get(target)?.announce(text);
  }

  summaries() {
    return [...this.rooms.values()].map((r) => r.summary()).sort((a, b) => b.createdAt - a.createdAt);
  }

  notifyTeachers() {
    if (this.teachers.size === 0) return;
    const msg = JSON.stringify({ t: 'rooms', rooms: this.summaries() });
    this.teachers.forEach((ws) => ws.readyState === 1 && ws.send(msg));
  }

  #sweep() {
    const now = Date.now();
    for (const room of [...this.rooms.values()]) {
      const anyoneHere = room.members.some((m) => m.ws);
      if (!anyoneHere && now - room.lastActive > STALE_ROOM_MS) this.delete(room.code);
    }
  }

  close() {
    clearInterval(this.sweeper);
    this.rooms.forEach((r) => r.driver?.stop());
  }
}
