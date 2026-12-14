/**
 * 학생용 Firebase 컨트롤러. OnlineController(WebSocket)와 같은 모양이라 화면 코드는 둘을 구분하지 않는다.
 *
 * 학생은 게임 규칙을 돌리지 않는다. 행동 요청을 DB에 올리면 호스트(교사 브라우저)가 처리하고,
 * 자기 좌석의 시야(views/{code}/{uid})만 돌려준다.
 */
import { loadFirebase, friendlyError, plain } from './client.js';
import { cleanText } from '../../../shared/roomCore.js';
import { decodeState } from './codec.js';

const HOST_STALE_MS = 45000;

export class FirebaseController {
  /**
   * @param {{code:string, name:string, handlers:{onLobby:Function, onUpdate:Function, onJoinFailed:Function,
   *   onClosed:Function, onAnnounce:Function, onRejected:Function, onConnection:Function}}} opts
   */
  constructor({ code, name, handlers }) {
    this.kind = 'online';
    this.code = code.toUpperCase();
    this.name = cleanText(name, 10, '학생'); // 보안 규칙의 이름 길이 제한(12자)을 넘지 않게
    this.handlers = handlers;
    this.stops = [];
    this.lastSeq = 0;
    this.lastErrSeq = 0;
    this.lastAnnounce = 0;
    this.inGame = false;
    this.seenInLobby = false;
    this.done = false;
    this.netOnline = true;
    this.hostDown = false;
    this.meta = null;
  }

  async connect() {
    let fb;
    try {
      fb = await loadFirebase();
    } catch (err) {
      this.handlers.onJoinFailed(friendlyError(err), false);
      return;
    }
    this.fb = fb;
    const { sdk, db, uid } = fb;
    const at = (path) => sdk.ref(db, path);
    this.at = at;
    this.uid = uid;
    this.memberRef = at(`roomsPub/${this.code}/members/${uid}`);

    let pub;
    try {
      pub = (await sdk.get(at(`roomsPub/${this.code}`))).val();
    } catch (err) {
      this.handlers.onJoinFailed(friendlyError(err), false);
      return;
    }
    if (!pub?.meta) return this.#fail('존재하지 않는 방 코드입니다. 코드를 다시 확인해 주세요.');
    if (fb.now() - Number(pub.meta.hostBeat || 0) > HOST_STALE_MS) {
      return this.#fail('선생님 화면이 닫혀 있는 방입니다. 선생님께 확인해 주세요.');
    }

    const mine = pub.members?.[uid];
    const lobbyMembers = pub.lobby?.members || [];
    if (mine) {
      this.name = String(mine.name);
    } else {
      if (pub.lobby?.started) return this.#fail('이미 게임이 시작된 방입니다.');
      if (lobbyMembers.length >= Number(pub.meta.maxPlayers)) return this.#fail('방이 가득 찼습니다.');
      const base = this.name.slice(0, 8);
      let n = 2;
      while (lobbyMembers.some((m) => m.name === this.name)) this.name = `${base}${n++}`;
    }

    this.meta = pub.meta;
    this.#listen();
  }

  #fail(text) {
    this.done = true;
    this.handlers.onJoinFailed(text, false);
  }

  /** 입장 정보를 쓰고, 접속이 끊기면 자동으로 online=false가 되게 한다 */
  async #announcePresence() {
    const { sdk } = this.fb;
    try {
      const exists = (await sdk.get(this.memberRef)).exists();
      if (exists) await sdk.update(this.memberRef, { name: this.name, online: true });
      else await sdk.set(this.memberRef, { name: this.name, joinedAt: sdk.serverTimestamp(), online: true });
      sdk.onDisconnect(this.memberRef).update({ online: false });
    } catch (err) {
      if (!this.done) this.handlers.onRejected(friendlyError(err));
    }
  }

  #listen() {
    const { sdk } = this.fb;
    const at = this.at;

    this.stops.push(
      sdk.onValue(at('.info/connected'), (s) => {
        this.netOnline = s.val() === true;
        if (this.netOnline) this.#announcePresence();
        this.#reportConnection();
      }),

      sdk.onValue(at(`roomsPub/${this.code}`), (s) => this.#onRoom(s.val())),

      sdk.onValue(at(`views/${this.code}/${this.uid}`), (s) => this.#onView(s.val()))
    );

    // 선생님 화면(호스트)이 살아 있는지 주기적으로 확인
    const timer = setInterval(() => this.#reportConnection(), 10000);
    this.stops.push(() => clearInterval(timer));
  }

  #reportConnection() {
    if (this.done) return;
    const beat = Number(this.meta?.hostBeat || 0);
    this.hostDown = Boolean(beat) && this.fb.now() - beat > HOST_STALE_MS;
    this.handlers.onConnection(!this.netOnline ? 'offline' : this.hostDown ? 'host' : 'online');
  }

  #onRoom(pub) {
    if (this.done) return;
    if (!pub?.meta) {
      this.#close('선생님이 방을 삭제했습니다.');
      return;
    }
    this.meta = pub.meta;

    const a = pub.announce;
    if (a && Number(a.ts) > this.lastAnnounce) {
      this.lastAnnounce = Number(a.ts);
      this.handlers.onAnnounce({ text: String(a.text), ts: a.ts });
    }

    const lobby = pub.lobby;
    if (!lobby || lobby.started || this.inGame) return;
    const members = lobby.members || [];
    const me = members.find((m) => m.id === this.uid);
    if (me) this.seenInLobby = true;
    else if (this.seenInLobby) return; // 방금 나가는 중이거나 밀려난 경우 — 시야 쪽 오류가 처리한다
    else return; // 아직 내 입장이 반영되기 전
    this.handlers.onLobby({ room: { ...lobby, members }, host: Boolean(me.host) });
  }

  #onView(v) {
    if (this.done || !v) return;

    if (v.error && Number(v.error.seq) > this.lastErrSeq) {
      this.lastErrSeq = Number(v.error.seq);
      if (typeof v.data !== 'string') {
        this.done = true;
        this.#stop();
        this.handlers.onJoinFailed(String(v.error.text), false);
        return;
      }
      this.handlers.onRejected(String(v.error.text));
    }
    if (typeof v.data !== 'string' || v.seq === this.lastSeq) return;

    const state = decodeState(v.data);
    if (!state) return;
    const log = (state.log || []).filter(Boolean);
    // 처음 받을 때(재접속 포함)는 마지막 묶음만 보여 준다. 이미 지난 연출을 모두 되풀이하지 않기 위해서다.
    const fresh = this.lastSeq === 0 ? log.slice(-1) : log.filter((e) => e.seq > this.lastSeq);
    const events = fresh.flatMap((e) => e.events || []);
    this.lastSeq = v.seq;
    this.inGame = true;
    this.handlers.onUpdate({ view: state.view, events, paused: Boolean(state.paused), rematch: state.rematch || null });
  }

  #close(reason) {
    this.done = true;
    this.#stop();
    this.handlers.onClosed(reason);
  }

  #stop() {
    this.stops.forEach((s) => s());
    this.stops = [];
  }

  /* ------------------------------ 행동 보내기 ------------------------------ */

  #push(body) {
    if (this.done || !this.fb) return;
    const { sdk } = this.fb;
    sdk.push(this.at(`actions/${this.code}`), plain({ uid: this.uid, ...body })).catch((err) => {
      this.handlers.onRejected(friendlyError(err));
    });
  }

  act(action) {
    this.#push({ kind: 'act', action });
  }

  setAvatar(avatar) {
    this.#push({ kind: 'avatar', avatar });
  }

  start() {
    this.#push({ kind: 'start' });
  }

  rematch() {
    this.#push({ kind: 'rematch' });
  }

  leave() {
    if (this.done) return;
    this.done = true;
    this.#stop();
    if (!this.fb) return;
    const { sdk } = this.fb;
    sdk.onDisconnect(this.memberRef).cancel();
    // 대기실이면 자리를 비우고, 게임 중이면 접속만 끊는다 (봇이 대신 둔다)
    (this.inGame ? sdk.update(this.memberRef, { online: false }) : sdk.remove(this.memberRef)).catch(() => {});
  }
}
