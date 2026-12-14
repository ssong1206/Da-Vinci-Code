/**
 * 싱글 플레이(AI 대전) 컨트롤러.
 * 서버 없이 브라우저 안에서 같은 엔진(shared/engine.js)을 돌린다.
 * 온라인과 똑같이 "내 시야(view)"만 화면에 넘기므로 화면 코드는 둘을 구분하지 않는다.
 */
import { createGame, applyAction, makeView } from '../../shared/engine.js';
import { GameDriver } from '../../shared/driver.js';
import { assignAvatars } from '../../shared/characters.js';

const BOT_NAMES = ['알파봇', '베타봇', '감마봇'];

export class LocalController {
  /**
   * @param {{playerName:string, playerCount:number, includeJoker:boolean, avatar?:string|null,
   *          handlers:{onUpdate:Function, onRejected?:Function}}} opts
   */
  constructor({ playerName, playerCount, includeJoker, avatar = null, handlers }) {
    this.kind = 'local';
    this.config = { playerName, playerCount, includeJoker, avatar };
    this.handlers = handlers;
    this.state = null;
    this.driver = null;
  }

  start() {
    this.driver?.stop();
    const { playerName, playerCount, includeJoker, avatar } = this.config;
    const avatars = assignAvatars([avatar, ...Array(playerCount - 1).fill(null)]);
    const players = [
      { name: playerName, isAI: false, avatar: avatars[0] },
      ...BOT_NAMES.slice(0, playerCount - 1).map((name, i) => ({ name, isAI: true, avatar: avatars[i + 1] }))
    ];
    this.state = createGame({ players, includeJoker, mode: 'single' });
    this.driver = new GameDriver({
      getState: () => this.state,
      onApplied: (events) => this.#emit(events)
    });
    this.#emit([{ type: 'newGame' }]);
    this.driver.pump();
  }

  act(action) {
    if (!this.state) return;
    const result = applyAction(this.state, 0, action);
    if (!result.ok) {
      this.handlers.onRejected?.(result.error);
      return;
    }
    this.#emit(result.events);
    this.driver.pump();
  }

  rematch() {
    this.start();
  }

  leave() {
    this.driver?.stop();
    this.state = null;
  }

  #emit(events) {
    this.handlers.onUpdate({ view: makeView(this.state, 0), events, paused: false, rematch: null });
  }
}
