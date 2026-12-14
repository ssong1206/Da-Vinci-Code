import { toggle } from './dom.js';
import { session } from './session.js';

/** 로비 / 교사 대시보드 / 게임 화면 중 하나만 보여 준다 */
export function switchScreen(target) {
  session.screen = target;
  toggle('screen-lobby', target === 'lobby');
  toggle('screen-teacher', target === 'teacher');
  toggle('screen-game', target === 'game');
}
