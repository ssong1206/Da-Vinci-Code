/**
 * 3D 캔버스 입력 (레이캐스트). 무엇을 눌렀는지만 판단하고,
 * 실제 행동은 presenter가 등록한 `intents`가 처리한다.
 */
import { threeEnv } from './env.js';
import { session } from '../session.js';
import { canInteract } from '../selectors.js';

let intents = { onDeck() {}, onOpponentTile() {}, onPenaltyTile() {}, onToast() {} };

export function setIntents(next) {
  intents = { ...intents, ...next };
}

function raycast(event) {
  const rect = threeEnv.renderer.domElement.getBoundingClientRect();
  threeEnv.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  threeEnv.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  threeEnv.raycaster.setFromCamera(threeEnv.pointer, threeEnv.camera);
  return threeEnv.raycaster.intersectObjects(threeEnv.interactiveMeshes, false);
}

export function onCanvasPointerMove(event) {
  if (!threeEnv.ready || !session.view || !canInteract()) {
    threeEnv.hoveredMesh = null;
    return;
  }
  const hits = raycast(event);
  threeEnv.hoveredMesh = hits.length > 0 ? hits[0].object : null;
}

export function onCanvasPointerDown(event) {
  const view = session.view;
  if (!threeEnv.ready || !view || !canInteract()) return;

  const hits = raycast(event);
  if (hits.length === 0) return;
  const ud = hits[0].object.userData;
  if (!ud) return;

  // 1) 중앙 더미에서 타일 뽑기
  if (view.phase === 'DRAW' && ud.type === 'DECK') {
    intents.onDeck(ud.color);
    return;
  }

  // 2) 상대 타일 지목 (적중 직후 DECIDE 단계에서도 바로 이어서 가능)
  if ((view.phase === 'GUESS' || view.phase === 'DECIDE') && ud.type === 'HAND_TILE') {
    if (ud.seat === view.mySeat) {
      intents.onToast('상대방의 서 있는 타일을 터치해 주세요.');
      return;
    }
    const target = view.players[ud.seat];
    const tile = target.hand[ud.tileIdx];
    if (target.eliminated || tile.revealed) {
      intents.onToast('이미 공개된 타일입니다. 서 있는 타일을 선택하세요.');
      return;
    }
    intents.onOpponentTile(ud.seat, ud.uid);
    return;
  }

  // 3) 더미 소진 후 오답: 내 숨겨진 타일 1개 공개
  if (view.phase === 'PENALTY_REVEAL' && ud.type === 'HAND_TILE') {
    if (ud.seat !== view.mySeat) {
      intents.onToast('내 서 있는 타일 중 1개를 터치해 공개하세요.');
      return;
    }
    if (view.players[view.mySeat].hand[ud.tileIdx].revealed) {
      intents.onToast('이미 공개된 타일입니다.');
      return;
    }
    intents.onPenaltyTile(ud.uid);
  }
}
