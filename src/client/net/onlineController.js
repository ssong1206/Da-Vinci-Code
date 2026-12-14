/**
 * 온라인(모둠 방) 컨트롤러 — 서버와 WebSocket으로 통신한다.
 * 게임 규칙은 서버가 판정한다. 클라이언트는 행동을 보내고 "내 시야"만 받는다.
 *
 * 연결이 끊기면 자동으로 다시 접속하고, 저장해 둔 토큰으로 같은 좌석에 복귀한다.
 * (끊긴 동안은 서버의 AI 봇이 대신 둔다.)
 */
const RETRY_MS = 2000;
const MAX_RETRIES = 30;

export const wsUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
const tokenKey = (code) => `dvc.token.${code}`;

export class OnlineController {
  /**
   * @param {{code:string, name:string, handlers:{
   *   onLobby:Function, onUpdate:Function, onJoinFailed:Function, onClosed:Function,
   *   onAnnounce:Function, onRejected:Function, onConnection:Function}}} opts
   */
  constructor({ code, name, handlers }) {
    this.kind = 'online';
    this.code = code.toUpperCase();
    this.name = name;
    this.handlers = handlers;
    this.ws = null;
    this.joined = false;
    this.leaving = false;
    this.retries = 0;
  }

  connect() {
    this.leaving = false;
    const ws = new WebSocket(wsUrl());
    this.ws = ws;

    ws.addEventListener('open', () => {
      this.retries = 0;
      const token = sessionStorage.getItem(tokenKey(this.code));
      this.#send({ t: 'join', code: this.code, name: this.name, token });
    });

    ws.addEventListener('message', (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      this.#handle(msg);
    });

    ws.addEventListener('close', () => {
      if (this.ws !== ws || this.leaving) return;
      this.handlers.onConnection('offline');
      this.#retry();
    });
    ws.addEventListener('error', () => {});
  }

  #retry() {
    if (this.retries >= MAX_RETRIES) {
      this.handlers.onConnection('failed');
      return;
    }
    this.retries += 1;
    setTimeout(() => {
      if (!this.leaving) this.connect();
    }, RETRY_MS);
  }

  #handle(msg) {
    switch (msg.t) {
      case 'joined':
        this.joined = true;
        sessionStorage.setItem(tokenKey(this.code), msg.token);
        this.name = msg.name;
        this.handlers.onConnection('online');
        break;
      case 'join_failed':
        // 재접속 중에 방이 사라진 경우도 여기로 온다
        this.leaving = true;
        sessionStorage.removeItem(tokenKey(this.code));
        this.handlers.onJoinFailed(msg.error, this.joined);
        break;
      case 'lobby':
        this.handlers.onLobby({ room: msg.room, host: msg.host });
        break;
      case 'state':
        this.handlers.onUpdate({ view: msg.view, events: msg.events || [], paused: msg.paused, rematch: msg.rematch });
        break;
      case 'announce':
        this.handlers.onAnnounce({ text: msg.text, ts: msg.ts });
        break;
      case 'rejected':
      case 'error':
        this.handlers.onRejected(msg.error);
        break;
      case 'closed':
        this.leaving = true;
        sessionStorage.removeItem(tokenKey(this.code));
        this.handlers.onClosed(msg.reason);
        break;
      default:
    }
  }

  #send(msg) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  act(action) {
    this.#send({ t: 'act', action });
  }

  setAvatar(avatar) {
    this.#send({ t: 'avatar', avatar });
  }

  start() {
    this.#send({ t: 'start' });
  }

  rematch() {
    this.#send({ t: 'rematch' });
  }

  leave() {
    this.leaving = true;
    this.#send({ t: 'leave' });
    sessionStorage.removeItem(tokenKey(this.code));
    this.ws?.close();
    this.ws = null;
  }
}
