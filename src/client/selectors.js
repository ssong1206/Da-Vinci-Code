/** 화면 상태에서 파생되는 값들 (모달이 열려 있는지, 내 차례인지 등) */
import { isVisible } from './dom.js';
import { session } from './session.js';
import { threeEnv } from './three/env.js';

const BLOCKING_MODALS = [
  'modal-direction',
  'modal-guess',
  'modal-quick-rules',
  'modal-joker',
  'modal-commit-normal',
  'modal-setup-ready',
  'modal-rules',
  'modal-waiting',
  'overlay-paused',
  'overlay-offline'
];

export const isAnyBlockingModalOpen = () => BLOCKING_MODALS.some(isVisible);

export function isAnyTileAnimating() {
  for (const entry of threeEnv.tileMeshesMap.values()) {
    if (entry.mode !== 'IDLE') return true;
  }
  return false;
}

/** 지금 턴이 내 것이고 탈락하지 않았는가 */
export function isMyTurn(view = session.view) {
  if (!view || view.mySeat === null) return false;
  return view.turnIndex === view.mySeat && !view.players[view.mySeat].eliminated;
}

/** 3D 보드를 눌러 행동할 수 있는 상태인가 */
export function canInteract() {
  const v = session.view;
  return Boolean(v) && session.screen === 'game' && !session.paused && isMyTurn(v) && !isAnyBlockingModalOpen() && !isAnyTileAnimating();
}
