/**
 * 교사 대시보드가 쓰는 두 가지 뒷단. 같은 모양이라 화면(ui/teacher.js)은 어느 쪽인지 모른다.
 *
 *   handlers = {
 *     onStatus(text, tone),     // 연결 배지 ('ok' | 'warn' | 'bad')
 *     onAuthed(),               // 대시보드 사용 가능
 *     onAuthError(text),        // 인증/연결 실패
 *     onRooms(rooms)            // 방 목록(요약) 갱신
 *   }
 *
 * 공통 메서드: connect(), auth(pin), createRoom(opts), deleteRoom(code), setPaused(code, paused),
 *              pauseAll(paused), announce(target, text), joinUrl(code), qrSrc(url), close()
 */
import { wsUrl } from './onlineController.js';
import { loadFirebase, friendlyError } from './firebase/client.js';
import { FirebaseRoomHost } from './firebase/roomHost.js';
import { cleanText } from '../../shared/roomCore.js';

/* ----------------------------- Node 서버 방식 ----------------------------- */

export class ServerTeacher {
  constructor(handlers) {
    this.handlers = handlers;
    this.kind = 'server';
    this.requiresPin = true;
    this.pinHelp = '서버를 실행한 터미널에 표시된 <b class="text-amber-300">교사 PIN</b>을 입력하세요.';
    this.ws = null;
  }

  #send(msg) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  connect() {
    if (this.ws && this.ws.readyState <= 1) return;
    this.handlers.onStatus('연결 중', 'warn');
    const ws = new WebSocket(wsUrl());
    this.ws = ws;
    ws.addEventListener('open', () => this.handlers.onStatus('PIN 인증 필요', 'warn'));
    ws.addEventListener('message', (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg.t === 'teacher_ok') {
        this.handlers.onStatus('서버 연결됨', 'ok');
        this.handlers.onAuthed();
      } else if (msg.t === 'teacher_denied' || msg.t === 'error') this.handlers.onAuthError(msg.error);
      else if (msg.t === 'rooms') this.handlers.onRooms(msg.rooms);
    });
    ws.addEventListener('close', () => {
      this.handlers.onStatus('연결 끊김', 'bad');
      this.handlers.onDisconnected?.();
    });
  }

  auth(pin) {
    this.#send({ t: 'teacher_auth', pin });
  }

  createRoom(opts) {
    this.#send({ t: 'room_create', ...opts });
  }

  deleteRoom(code) {
    this.#send({ t: 'room_delete', code });
  }

  setPaused(code, paused) {
    this.#send({ t: 'room_pause', code, paused });
  }

  pauseAll(paused) {
    this.#send({ t: 'pause_all', paused });
  }

  announce(target, text) {
    this.#send({ t: 'announce', target, text });
  }

  /** 같은 와이파이의 학생 기기가 열 수 있는 주소 (localhost로 열었다면 서버가 알려 준 LAN 주소) */
  async joinUrl(code) {
    let base = location.origin;
    if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
      try {
        const info = await (await fetch('./api/info')).json();
        if (info.lan && info.lan.length > 0) base = info.lan[0];
      } catch {
        /* 서버 정보를 못 받으면 현재 주소 사용 */
      }
    }
    return `${base}/?room=${code}`;
  }

  async qrSrc(url) {
    return `./api/qr?text=${encodeURIComponent(url)}`;
  }

  close() {
    this.ws?.close();
    this.ws = null;
  }
}

/* ------------------------------ Firebase 방식 ------------------------------ */

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
}

/**
 * 이 브라우저가 방의 호스트가 된다. 규칙 엔진도 이 탭에서 돌아가므로
 * 학생이 플레이하는 동안 교사 탭을 닫으면 안 된다.
 */
export class FirebaseTeacher {
  constructor(handlers) {
    this.handlers = handlers;
    this.kind = 'firebase';
    this.requiresPin = true;
    this.pinHelp = 'Firebase 콘솔에서 직접 정해 둔 <b class="text-amber-300">교사 PIN</b>을 입력하세요.';
    this.hosts = new Map();
    this.fb = null;
    this.entered = false;
    this.ready = null;
  }

  /**
   * 연결 후, 이 브라우저가 이미 교사로 등록되어 있으면 PIN 입력 없이 들어간다.
   * 등록 정보(teachers/{uid})는 DB가 현재 PIN과 맞는지 다시 검사하므로, PIN을 바꾸면 자동으로 무효가 된다.
   */
  connect() {
    this.ready = this.#connect();
    return this.ready;
  }

  async #connect() {
    this.handlers.onStatus('연결 중', 'warn');
    try {
      this.fb = await loadFirebase();
      const { sdk, db, uid } = this.fb;
      const saved = (await sdk.get(sdk.ref(db, `teachers/${uid}`))).val();
      if (typeof saved === 'string' && (await this.#register(saved))) {
        await this.#enter();
        return;
      }
    } catch (err) {
      this.handlers.onStatus('연결 실패', 'bad');
      this.handlers.onAuthError(friendlyError(err));
      return;
    }
    this.handlers.onStatus('PIN 인증 필요', 'warn');
  }

  /** PIN을 DB에 적어 본다. DB 규칙이 설정된 PIN과 같을 때만 쓰기를 허락한다. */
  async #register(pin) {
    const { sdk, db, uid } = this.fb;
    try {
      await sdk.set(sdk.ref(db, `teachers/${uid}`), pin);
      return true;
    } catch (err) {
      if (/permission/i.test(String(err?.code || err?.message))) return false;
      throw err;
    }
  }

  async auth(pin) {
    await this.ready; // 연결이 끝나기 전에 PIN을 제출해도 무시되지 않게 한다
    if (!this.fb) return;
    const value = String(pin ?? '').trim();
    if (!value) return this.handlers.onAuthError('PIN을 입력해 주세요.');
    try {
      if (await this.#register(value)) await this.#enter();
      else this.handlers.onAuthError('PIN이 맞지 않습니다. (Firebase 콘솔에 PIN을 아직 정하지 않았다면 먼저 정해 주세요.)');
    } catch (err) {
      this.handlers.onAuthError(friendlyError(err));
    }
  }

  async #enter() {
    if (this.entered) return;
    this.entered = true;
    try {
      await this.#removeStaleRooms();
    } catch {
      /* 정리는 다음 접속 때 다시 시도한다 */
    }
    // 탭을 닫거나 이동할 때 최대한 방을 정리한다 (못 지워도 다음 접속 때 #removeStaleRooms가 정리한다)
    window.addEventListener('pagehide', () => this.close());
    this.handlers.onStatus('Firebase 연결됨', 'ok');
    this.handlers.onAuthed();
    this.#emit();
  }

  /** 이 브라우저(같은 익명 계정)가 예전에 열었다가 닫힌 방을 정리한다 */
  async #removeStaleRooms() {
    const { sdk, db, uid } = this.fb;
    const snap = await sdk.get(sdk.query(sdk.ref(db, 'roomsPub'), sdk.orderByChild('meta/hostUid'), sdk.equalTo(uid)));
    const codes = Object.keys(snap.val() || {});
    for (const code of codes) {
      // 방 정보(호스트 uid)가 남아 있어야 views·actions 를 지울 권한이 있으므로 마지막에 지운다
      await Promise.allSettled([sdk.remove(sdk.ref(db, `views/${code}`)), sdk.remove(sdk.ref(db, `actions/${code}`))]);
      await sdk.remove(sdk.ref(db, `roomsPub/${code}`)).catch(() => {});
    }
  }

  #emit() {
    const list = [...this.hosts.values()].map((h) => h.summary).sort((a, b) => b.createdAt - a.createdAt);
    this.handlers.onRooms(list);
  }

  async createRoom({ name, maxPlayers, includeJoker, fillBots }) {
    if (!this.fb) return;
    const { sdk, db } = this.fb;
    let code;
    do {
      code = randomCode();
    } while ((await sdk.get(sdk.ref(db, `roomsPub/${code}/meta`))).exists() || this.hosts.has(code));

    const max = [2, 3, 4].includes(Number(maxPlayers)) ? Number(maxPlayers) : 4;
    const host = new FirebaseRoomHost(
      this.fb,
      {
        code,
        name: cleanText(name, 20, `${this.hosts.size + 1}모둠`),
        maxPlayers: max,
        includeJoker: Boolean(includeJoker),
        fillBots: Boolean(fillBots)
      },
      () => this.#emit()
    );
    this.hosts.set(code, host);
    try {
      await host.open();
    } catch (err) {
      this.hosts.delete(code);
      // 방 만들기가 거부되면 PIN이 바뀌었을 수 있다 → 다시 PIN을 받는다
      if (/permission/i.test(String(err?.code || err?.message))) {
        this.entered = false;
        this.handlers.onAuthError('교사 인증이 만료되었습니다. PIN을 다시 입력해 주세요.');
      } else this.handlers.onAuthError(friendlyError(err));
    }
    this.#emit();
  }

  async deleteRoom(code) {
    const host = this.hosts.get(code);
    if (!host) return;
    this.hosts.delete(code);
    await host.destroy();
    this.#emit();
  }

  setPaused(code, paused) {
    this.hosts.get(code)?.setPaused(paused);
  }

  pauseAll(paused) {
    this.hosts.forEach((h) => h.setPaused(paused));
  }

  announce(target, text) {
    if (target === 'ALL') this.hosts.forEach((h) => h.announce(text));
    else this.hosts.get(target)?.announce(text);
  }

  async joinUrl(code) {
    const base = `${location.origin}${location.pathname.replace(/index\.html$/, '')}`;
    return `${base}?room=${code}`;
  }

  async qrSrc(url) {
    return this.fb.sdk.qrDataUrl(url, { margin: 1, width: 360 });
  }

  /** 교사 화면을 떠난다. 방은 이 탭에서만 돌아가므로 모두 닫는다. */
  close() {
    const hosts = [...this.hosts.values()];
    this.hosts.clear();
    hosts.forEach((h) => h.destroy());
  }
}

export async function createTeacherBackend(kind, handlers) {
  return kind === 'firebase' ? new FirebaseTeacher(handlers) : new ServerTeacher(handlers);
}
