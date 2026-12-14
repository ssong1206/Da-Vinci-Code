/**
 * 봇(및 자리를 비운 사람)의 행동을 일정 간격으로 실행하는 구동기.
 *
 * 일시정지 중에는 아무것도 하지 않다가, `setPaused(false)`가 호출되면 스스로 다시 시작한다.
 * (원본 게임은 일시정지 중에 AI 타이머가 그냥 끝나 버려서 재개해도 영영 멈추는 버그가 있었다.)
 */
import { PHASE, applyAction, awaitedSeats } from './engine.js';
import { decide } from './ai.js';

/** 단계별 봇 반응 지연(ms). 사람이 따라갈 수 있는 속도로 맞춘다. */
export function defaultDelay(state) {
  switch (state.phase) {
    case PHASE.SETUP:
      return 900 + Math.random() * 1200;
    case PHASE.DICE:
      return 700 + Math.random() * 600;
    case PHASE.DIRECTION:
      return 1000;
    case PHASE.DRAW:
      return 900;
    case PHASE.GUESS:
      return 1500;
    case PHASE.DECIDE:
      return 1300;
    default:
      return 900;
  }
}

const isBot = (player) => player.isAI || player.away;

export class GameDriver {
  /**
   * @param {object} opts
   * @param {() => object|null} opts.getState 현재 게임 상태
   * @param {(events:object[], seat:number, action:object) => void} opts.onApplied 봇이 행동한 뒤 호출
   * @param {(state:object) => number} [opts.delay]
   * @param {{set:Function, clear:Function}} [opts.timers] 테스트용 타이머 주입
   */
  constructor({ getState, onApplied, delay = defaultDelay, timers }) {
    this.getState = getState;
    this.onApplied = onApplied;
    this.delay = delay;
    this.timers = timers || { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) };
    this.paused = false;
    this.timer = null;
    this.lastError = null;
  }

  /** 봇이 행동할 차례면 예약한다. 상태가 바뀔 때마다 호출한다. */
  pump() {
    if (this.timer !== null || this.paused) return;
    const state = this.getState();
    if (!state || state.phase === PHASE.GAMEOVER) return;
    if (!this.#botSeat(state)) return;

    this.timer = this.timers.set(() => {
      this.timer = null;
      if (this.paused) return; // 재개 시 setPaused(false)가 다시 pump 한다.
      const st = this.getState();
      if (!st || st.phase === PHASE.GAMEOVER) return;
      const found = this.#botSeat(st);
      if (!found) return;

      const action = decide(st, found.seat);
      const result = action ? applyAction(st, found.seat, action) : { ok: false, error: '결정 없음', events: [] };
      if (!result.ok) {
        // 봇이 규칙 위반 행동을 했다면 버그다. 무한 루프를 막기 위해 멈추고 기록한다.
        this.lastError = `봇 행동 실패(${st.phase}, seat ${found.seat}): ${result.error}`;
        console.error(this.lastError, action);
        return;
      }
      this.onApplied(result.events, found.seat, action);
      this.pump();
    }, this.delay(state));
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    if (!this.paused) this.pump();
  }

  stop() {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
  }

  #botSeat(state) {
    const seat = awaitedSeats(state).find((s) => isBot(state.players[s]));
    return seat === undefined ? null : { seat };
  }
}
