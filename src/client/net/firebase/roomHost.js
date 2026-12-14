/**
 * 방 호스트: 방을 연 사람(교사)의 브라우저에서 게임을 돌린다.
 *
 *   규칙 엔진 + 봇 = RoomCore (이 브라우저의 메모리에만 있다)
 *   학생 → roomsPub/{code}/members/{uid}   입장·접속 상태 (자기 칸만 쓸 수 있음)
 *   학생 → actions/{code}/{id}             행동 요청 (호스트만 읽음)
 *   호스트 → views/{code}/{uid}            그 학생의 "자기 시야" (그 학생만 읽을 수 있음)
 *   호스트 → roomsPub/{code}/lobby|announce|meta
 *
 * 그래서 학생 브라우저에는 남의 숨은 패가 전달되지 않는다. (호스트 브라우저는 전체 상태를 가진다 — 교사를 신뢰하는 구조)
 */
import { RoomCore, cleanText } from '../../../shared/roomCore.js';
import { plain } from './client.js';
import { encodeState } from './codec.js';

const BEAT_MS = 15000;
const LOG_KEEP = 8;

export class FirebaseRoomHost {
  /**
   * @param {{sdk:object, db:object, uid:string}} fb
   * @param {{code:string, name:string, maxPlayers:number, includeJoker:boolean, fillBots:boolean}} opts
   * @param {() => void} onChange 방 상태가 바뀔 때 (교사 화면 갱신용)
   */
  constructor(fb, opts, onChange = () => {}) {
    this.fb = fb;
    this.code = opts.code;
    this.onChange = onChange;
    this.seqs = new Map(); // uid -> { seq, log }
    this.stops = [];
    this.beat = null;
    this.closed = false;

    const { sdk, db } = fb;
    const at = (path) => sdk.ref(db, path);
    this.at = at;

    this.core = new RoomCore({
      ...opts,
      out: {
        lobby: (info) => sdk.set(at(`roomsPub/${this.code}/lobby`), plain(info)).catch(() => {}),
        state: (uid, payload) => this.#writeState(uid, payload),
        announce: (a) => sdk.set(at(`roomsPub/${this.code}/announce`), plain(a)).catch(() => {}),
        error: (uid, text) => this.#writeError(uid, text),
        changed: () => this.onChange()
      }
    });
  }

  get summary() {
    return this.core.summary();
  }

  async open() {
    const { sdk, uid } = this.fb;
    await sdk.set(this.at(`roomsPub/${this.code}`), {
      meta: {
        name: this.core.name,
        maxPlayers: this.core.maxPlayers,
        includeJoker: this.core.includeJoker,
        fillBots: this.core.fillBots,
        hostUid: uid,
        createdAt: sdk.serverTimestamp(),
        hostBeat: sdk.serverTimestamp()
      },
      lobby: plain(this.core.lobbyInfo())
    });

    this.beat = setInterval(() => {
      sdk.set(this.at(`roomsPub/${this.code}/meta/hostBeat`), sdk.serverTimestamp()).catch(() => {});
    }, BEAT_MS);

    this.stops.push(
      sdk.onValue(this.at(`roomsPub/${this.code}/members`), (snap) => this.#syncMembers(snap.val() || {})),
      sdk.onChildAdded(this.at(`actions/${this.code}`), (snap) => this.#handleAction(snap))
    );
    this.onChange();
  }

  /* ------------------------------ 입력 처리 ------------------------------ */

  #syncMembers(val) {
    const { sdk } = this.fb;
    const entries = Object.entries(val)
      .map(([id, m]) => ({ id, name: String(m?.name ?? ''), online: m?.online !== false, joinedAt: Number(m?.joinedAt) || 0 }))
      .sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id));

    // 노드가 사라진 사람은 나간 것
    for (const m of [...this.core.members]) {
      if (!val[m.id]) this.core.leave(m.id);
    }

    for (const e of entries) {
      const known = this.core.members.find((m) => m.id === e.id);
      if (!known) {
        const r = this.core.join(e.id, cleanText(e.name, 10, '학생'));
        if (!r.ok) {
          this.#writeError(e.id, r.error, true);
          sdk.remove(this.at(`roomsPub/${this.code}/members/${e.id}`)).catch(() => {});
        } else if (!e.online) {
          this.core.setOnline(e.id, false);
        }
      } else {
        this.core.setOnline(e.id, e.online);
      }
      // 대기실에서 접속이 끊긴 사람의 노드는 정리한다 (게임 중에는 재접속을 위해 남김)
      if (!e.online && !this.core.game) sdk.remove(this.at(`roomsPub/${this.code}/members/${e.id}`)).catch(() => {});
    }
  }

  #handleAction(snap) {
    const { sdk } = this.fb;
    const v = snap.val();
    sdk.remove(snap.ref).catch(() => {});
    if (!v || typeof v.uid !== 'string') return;

    let err = null;
    if (v.kind === 'start') err = this.core.start(v.uid);
    else if (v.kind === 'avatar') err = this.core.setAvatar(v.uid, v.avatar);
    else if (v.kind === 'rematch') this.core.rematch(v.uid);
    else if (v.kind === 'act' && v.action && typeof v.action === 'object') err = this.core.act(v.uid, v.action);
    if (err) this.#writeError(v.uid, err);
  }

  /* ------------------------------ 출력 ------------------------------ */

  #writeState(uid, payload) {
    const { sdk } = this.fb;
    const st = this.seqs.get(uid) || { seq: 0, log: [] };
    st.seq = Math.max(st.seq + 1, Date.now());
    st.log = [...st.log, { seq: st.seq, events: payload.events || [] }].slice(-LOG_KEEP);
    this.seqs.set(uid, st);
    // Firebase는 null 값과 빈 배열을 저장하지 않고 버린다 (숨은 타일의 value:null, 빈 손패 등이 사라진다).
    // 그래서 시야는 JSON 문자열 한 덩어리로 저장해 값이 그대로 오가게 한다.
    const data = encodeState({ view: payload.view, paused: payload.paused, rematch: payload.rematch, log: st.log });
    sdk.set(this.at(`views/${this.code}/${uid}`), { seq: st.seq, data }).catch(() => {});
  }

  /** 거부된 행동이나 입장 실패를 그 사람에게만 알린다 */
  #writeError(uid, text, replace = false) {
    const { sdk } = this.fb;
    const error = { seq: Date.now(), text };
    // replace: 입장 실패처럼 보여 줄 시야가 없는 경우 / 아니면 기존 시야를 지우지 않고 error만 덧붙인다
    const write = replace ? sdk.set : sdk.update;
    write(this.at(`views/${this.code}/${uid}`), { error }).catch(() => {});
  }

  /* ------------------------------ 교사 제어 ------------------------------ */

  setPaused(paused) {
    this.core.setPaused(paused);
  }

  announce(text) {
    this.core.announce(text);
  }

  /** 방을 닫는다. 학생 화면에는 "방이 삭제됨"이 뜬다. */
  async destroy() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.beat);
    this.stops.forEach((stop) => stop());
    this.core.destroy();
    const { sdk } = this.fb;
    // 순서가 중요하다: views·actions 의 쓰기 규칙이 roomsPub/{code}/meta(호스트 uid)를 참조하므로 방 정보는 마지막에 지운다.
    await Promise.allSettled([sdk.remove(this.at(`views/${this.code}`)), sdk.remove(this.at(`actions/${this.code}`))]);
    await sdk.remove(this.at(`roomsPub/${this.code}`)).catch(() => {});
  }
}
