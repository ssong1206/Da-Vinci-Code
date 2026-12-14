/**
 * 방 한 개의 게임 진행 로직 (전송 방식과 무관).
 *
 * 규칙 엔진과 봇 드라이버를 감싸서 "누가 들어왔고, 누구 차례이고, 누구에게 무엇을 보여 줄지"를 관리한다.
 * 결과는 `out` 콜백으로만 내보낸다. 그래서 Firebase(교사 브라우저가 호스트)에서도,
 * 테스트(가짜 out)에서도 같은 코드가 돌아간다. server/rooms.js 의 Room 과 같은 규칙을 따른다.
 *
 * out = {
 *   lobby(info), state(memberId, {view, events, paused, rematch}), announce({text, ts}),
 *   error(memberId, text), changed()
 * }
 */
import { createGame, applyAction, makeView, PHASE } from './engine.js';
import { GameDriver } from './driver.js';
import { assignAvatars, cleanAvatar } from './characters.js';

export const BOT_NAMES = ['알파봇', '베타봇', '감마봇'];

/** 제어문자 제거 + 길이 제한 (HTML 이스케이프는 화면에 출력할 때 한다) */
export function cleanText(value, max, fallback = '') {
  const s = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
  return s || fallback;
}

export class RoomCore {
  /**
   * @param {{code:string, name:string, maxPlayers:number, includeJoker:boolean, fillBots:boolean,
   *          out:object, timers?:object, now?:()=>number}} opts
   */
  constructor({ code, name, maxPlayers, includeJoker, fillBots, out, timers, now = Date.now }) {
    this.code = code;
    this.name = name;
    this.maxPlayers = maxPlayers;
    this.includeJoker = includeJoker;
    this.fillBots = fillBots;
    this.out = out;
    this.timers = timers;
    this.now = now;
    this.createdAt = now();
    this.members = []; // { id, name, online, seat, avatar }
    this.game = null;
    this.paused = false;
    this.announcement = null;
    this.rematchVotes = new Set();
    this.driver = null;
  }

  get status() {
    if (!this.game) return '대기중';
    if (this.paused) return '일시정지';
    if (this.game.phase === PHASE.GAMEOVER) return '종료';
    return '진행중';
  }

  get onlineHumans() {
    return this.members.filter((m) => m.online && m.seat !== null);
  }

  #find(id) {
    return this.members.find((m) => m.id === id) || null;
  }

  /* ----------------------------- 입장/퇴장 ----------------------------- */

  /** @returns {{ok:true, reconnect:boolean}|{ok:false, error:string}} */
  join(id, name) {
    const existing = this.#find(id);
    if (existing) {
      existing.online = true;
      if (this.game && existing.seat !== null) this.game.players[existing.seat].away = false;
      this.#changed();
      return { ok: true, reconnect: true };
    }
    if (this.game) return { ok: false, error: '이미 게임이 시작된 방입니다.' };
    if (this.members.length >= this.maxPlayers) return { ok: false, error: '방이 가득 찼습니다.' };

    let finalName = cleanText(name, 10, '학생');
    let n = 2;
    while (this.members.some((m) => m.name === finalName)) finalName = `${cleanText(name, 8, '학생')}${n++}`;

    this.members.push({ id, name: finalName, online: true, seat: null, avatar: null });
    this.#changed();
    return { ok: true, reconnect: false };
  }

  /** 접속이 끊기거나(online=false) 다시 붙었을 때. 대기실이면 자리를 비우고, 게임 중이면 봇이 대신 둔다. */
  setOnline(id, online) {
    const m = this.#find(id);
    if (!m) return;
    if (m.online === online) return;
    m.online = online;
    if (online) {
      if (this.game && m.seat !== null) this.game.players[m.seat].away = false;
    } else if (!this.game) {
      this.members = this.members.filter((x) => x !== m);
    } else if (m.seat !== null) {
      this.game.players[m.seat].away = true;
      this.rematchVotes.delete(m.id);
      this.driver.pump();
    }
    this.#changed();
  }

  leave(id) {
    this.setOnline(id, false);
  }

  /* ----------------------------- 게임 진행 ----------------------------- */

  /** 대기실에서 동물 캐릭터를 고른다. 오류 문자열 또는 null */
  setAvatar(id, avatar) {
    const m = this.#find(id);
    if (!m) return '방에 없는 사용자입니다.';
    if (this.game) return '이미 게임이 시작되어 바꿀 수 없습니다.';
    const clean = cleanAvatar(avatar);
    if (!clean) return '알 수 없는 캐릭터입니다.';
    if (m.avatar !== clean) {
      m.avatar = clean;
      this.#changed();
    }
    return null;
  }

  /** 방장(첫 입장자)만 시작할 수 있다 */
  start(id) {
    if (this.game) return '이미 시작되었습니다.';
    if (this.members[0]?.id !== id) return '방장만 시작할 수 있습니다.';
    this.#newGame();
    return null;
  }

  #newGame() {
    this.driver?.stop();
    const humans = this.members.filter((m) => m.online);
    this.members = humans.length > 0 ? humans : this.members;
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
      onApplied: (events) => this.#broadcastState(events),
      timers: this.timers
    });
    this.driver.setPaused(this.paused);
    this.#broadcastState([{ type: 'newGame' }]);
    this.driver.pump();
  }

  /** 플레이어의 행동. 오류 문자열 또는 null */
  act(id, action) {
    const m = this.#find(id);
    if (!this.game || !m || m.seat === null) return '게임이 시작되지 않았습니다.';
    if (this.paused) return '선생님이 게임을 일시정지했습니다.';
    const result = applyAction(this.game, m.seat, action);
    if (!result.ok) return result.error;
    this.#broadcastState(result.events);
    this.driver.pump();
    return null;
  }

  /** 다시 하기 투표 — 접속 중인 사람이 모두 누르면 새 게임 */
  rematch(id) {
    const m = this.#find(id);
    if (!this.game || this.game.phase !== PHASE.GAMEOVER || !m || m.seat === null) return;
    this.rematchVotes.add(id);
    if (this.onlineHumans.every((x) => this.rematchVotes.has(x.id))) this.#newGame();
    else this.#broadcastState([]);
  }

  /* ------------------------------ 교사 제어 ------------------------------ */

  setPaused(paused) {
    this.paused = Boolean(paused);
    this.driver?.setPaused(this.paused);
    this.#broadcastState([]);
    this.out.changed();
  }

  announce(text) {
    this.announcement = { text, ts: this.now() };
    this.out.announce(this.announcement);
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
      started: Boolean(this.game),
      members: this.members.map((m, i) => ({ id: m.id, name: m.name, avatar: m.avatar, connected: m.online, host: i === 0 }))
    };
  }

  /** 새로 접속한 사람에게 현재 상태를 한 번 보낸다 */
  sendInitial(id) {
    if (this.announcement) this.out.announce(this.announcement);
    const m = this.#find(id);
    if (this.game && m?.seat !== null && m) this.#sendState(m, []);
    else this.out.lobby(this.lobbyInfo());
  }

  #sendState(member, events) {
    this.out.state(member.id, {
      view: makeView(this.game, member.seat),
      events,
      paused: this.paused,
      rematch: { votes: this.rematchVotes.size, needed: this.onlineHumans.length }
    });
  }

  #broadcastState(events) {
    this.members.forEach((m) => {
      if (m.seat !== null) this.#sendState(m, events);
    });
    this.out.changed();
  }

  #changed() {
    if (this.game) this.#broadcastState([]);
    else {
      this.out.lobby(this.lobbyInfo());
      this.out.changed();
    }
  }

  destroy() {
    this.driver?.stop();
  }
}
