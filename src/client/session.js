/**
 * 클라이언트의 현재 세션 상태 (싱글/온라인 공통).
 *
 * 게임 규칙 상태는 여기에 없다 — 컨트롤러(로컬 엔진 또는 서버)가 보내 준
 * "내 시야(view)"만 들고 있고, 화면 전용 임시 값(선택한 타일 등)을 함께 둔다.
 */
export const session = {
  screen: 'lobby', // lobby | teacher | game
  controller: null, // LocalController | OnlineController
  view: null, // 마지막으로 받은 시야 (engine.makeView 결과)
  paused: false, // 교사가 일시정지했는가
  selectedUid: null, // 추리하려고 고른 상대 타일
  decideDismissed: false, // [계속 추리하기]를 눌러 버튼을 숨긴 상태
  votedRematch: false,
  rematch: null, // { votes, needed }
  roomCode: null
};

/** 내 좌석 번호 (관전 중이면 0) */
export const mySeat = () => session.view?.mySeat ?? 0;

/** 컨트롤러(로컬 엔진 또는 서버)에 행동을 보낸다 */
export function act(action) {
  session.controller?.act(action);
}

export function resetSession() {
  session.controller = null;
  session.view = null;
  session.paused = false;
  session.selectedUid = null;
  session.decideDismissed = false;
  session.votedRematch = false;
  session.rematch = null;
  session.roomCode = null;
}
