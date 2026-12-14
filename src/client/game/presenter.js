/**
 * 프레젠터: 컨트롤러가 보내 준 "내 시야(view)"와 이벤트를 화면(3D·HUD·모달)에 반영한다.
 * 게임 규칙은 여기에 없다 — 규칙은 shared/engine.js(로컬) 또는 서버가 판정한다.
 */
import { $, show, hide, isVisible } from '../dom.js';
import { session, act, resetSession } from '../session.js';
import { switchScreen } from '../screens.js';
import { isMyTurn } from '../selectors.js';
import { threeEnv } from '../three/env.js';
import { sync3DTable, clear3DTable } from '../three/sync.js';
import { syncDice } from '../three/dice3d.js';
import { syncSeatActors, playSeatEvents, clearSeatActors } from './seatActors.js';
import { setIntents } from '../three/input.js';
import { updateHUD, showToast, showVerdictBadge, showComboBubble, showComboEnd, hideComboBubble } from '../ui/hud.js';
import { addLog, clearLog, describeEvent } from '../ui/log.js';
import { formatTile, valueLabel } from '../ui/format.js';
import { renderSetupModal, resetSetupModal, onSetupConfirm, hideSetupModal, showSetupModal } from '../ui/setupModal.js';
import { renderPlaceModal, bindPlaceModal } from '../ui/placeModal.js';
import { openGuessModal, closeGuessModal, bindGuessModal } from '../ui/guessModal.js';
import {
  renderDiceControls,
  renderDirectionModal,
  renderGameOverBar,
  renderPausedOverlay,
  bindFlowUi
} from '../ui/flowUi.js';

let lastGameId = null;

const OVERLAYS = [
  'modal-quick-rules', 'modal-setup-ready', 'modal-direction', 'modal-guess', 'modal-joker',
  'modal-commit-normal', 'modal-waiting', 'overlay-paused', 'overlay-offline', 'dice-controls',
  'gameover-bar', 'pending-tile-box', 'announcement-banner', 'log-panel'
];

/* ------------------------------ 진입/퇴장 ------------------------------ */

export function enterGame(controller, roomTitle) {
  session.controller = controller;
  session.view = null;
  lastGameId = null;
  $('hud-room-title').textContent = roomTitle;
  switchScreen('game');
}

/** 게임 화면에서 나가 로비로 돌아간다 */
export function leaveGame() {
  session.controller?.leave();
  sessionStorage.removeItem('dvc.active');
  OVERLAYS.forEach(hide);
  closeGuessModal();
  hideComboBubble(true);
  clear3DTable();
  clearSeatActors();
  resetSession();
  lastGameId = null;
  switchScreen('lobby');
}

/** 연결 상태 오버레이 (온라인) */
export function setConnection(state) {
  if (state === 'online') hide('overlay-offline');
  else {
    const text = {
      failed: '서버에 다시 연결하지 못했습니다.<br>메인으로 나가 다시 입장해 주세요.',
      host: '선생님 화면과 연결이 끊겼습니다.<br>선생님이 다시 접속하면 이어집니다.'
    };
    $('offline-text').innerHTML = text[state] || '다시 연결하는 중입니다...<br>그동안 AI 봇이 대신 둡니다.';
    show('overlay-offline');
  }
}

/* ------------------------------ 시야 갱신 ------------------------------ */

function resetForNewGame() {
  clear3DTable();
  clearSeatActors();
  clearLog();
  hideComboBubble(true);
  closeGuessModal();
  resetSetupModal();
  hide('pending-tile-box');
  hide('gameover-bar');
  hide('dice-controls');
  hide('modal-direction');
  session.votedRematch = false;
  session.decideDismissed = false;
  session.selectedUid = null;
  show('modal-quick-rules');
}

/** 공개되는 타일은 3D에서 금빛으로 번쩍인다 */
function collectRevealedUids(events) {
  const uids = new Set();
  events.forEach((ev) => {
    if (ev.type === 'guess' && ev.correct) uids.add(ev.targetUid);
    if (ev.type === 'pendingRevealed' || ev.type === 'penaltyReveal' || ev.type === 'jokerPlaced') uids.add(ev.uid);
    if (ev.type === 'gameover') ev.revealedUids.forEach((u) => uids.add(u));
  });
  return uids;
}

function processEvent(view, ev) {
  const text = describeEvent(view, ev);
  if (text) addLog(text);
  const nameOf = (seat) => view.players[seat]?.name ?? '';

  switch (ev.type) {
    case 'guess':
      if (ev.correct) {
        showVerdictBadge(true, `정답! (${formatTile({ color: ev.color, value: ev.value })})`);
        if (ev.combo >= 2) showComboBubble(nameOf(ev.seat), ev.combo);
      } else {
        if (ev.hadCombo) showComboEnd();
        else hideComboBubble(false);
        showVerdictBadge(false, `오답! (${valueLabel(ev.value)} 아님)`);
      }
      if (ev.seat === view.mySeat) session.decideDismissed = false;
      break;
    case 'turn':
      hideComboBubble(true);
      session.decideDismissed = false;
      if (ev.deckEmpty && ev.seat === view.mySeat) showToast('중앙 더미가 모두 소진되어 바로 추리를 진행합니다.');
      break;
    case 'diceTie':
      showToast(`동점(${ev.value}점)! 다시 굴려주세요.`);
      break;
    case 'eliminated':
      if (ev.seat === view.mySeat) showToast('모든 타일이 공개되어 탈락했습니다. 남은 게임을 관전합니다.');
      break;
    case 'gameover':
      hideComboBubble(false);
      break;
    default:
  }
}

/** 방금 뽑은 내 타일을 왼쪽 아래 상자에 보여 준다 (날아오는 애니메이션이 끝난 뒤) */
function updatePendingBox(view) {
  const pt = view.pendingTile;
  const visible =
    Boolean(pt) &&
    pt.value !== null &&
    !pt.revealed &&
    view.turnIndex === view.mySeat &&
    ['GUESS', 'DECIDE', 'PLACE_PENDING'].includes(view.phase);
  if (!visible) {
    hide('pending-tile-box');
    return;
  }
  const entry = threeEnv.tileMeshesMap.get(pt.uid);
  if (entry && (entry.mode === 'DRAW_ARC' || entry.mode === 'DRAW_STAND')) return; // 도착하면 다시 호출됨

  const vis = $('pending-tile-visual');
  vis.className =
    pt.color === 'black'
      ? 'w-11 h-14 rounded-lg bg-slate-800 text-white border-2 border-slate-500 flex items-center justify-center text-xl font-black shadow-lg'
      : 'w-11 h-14 rounded-lg bg-slate-100 text-slate-900 border-2 border-slate-400 flex items-center justify-center text-xl font-black shadow-lg';
  vis.textContent = pt.value === 'JOKER' ? '-' : String(pt.value);
  show('pending-tile-box');
}

/** 현재 단계에 맞는 모달만 열고 나머지는 닫는다 */
export function renderModals(view) {
  renderPausedOverlay(session.paused);

  if (view.phase === 'SETUP' && !isVisible('modal-quick-rules')) {
    renderSetupModal(view);
    showSetupModal();
  } else {
    hideSetupModal();
  }

  if (view.phase === 'DICE') renderDiceControls(view);
  else hide('dice-controls');

  if (view.phase === 'DIRECTION') renderDirectionModal(view);
  else hide('modal-direction');

  renderPlaceModal(view);

  if (!(['GUESS', 'DECIDE'].includes(view.phase) && isMyTurn(view))) closeGuessModal();

  updatePendingBox(view);

  if (view.phase === 'GAMEOVER') renderGameOverBar(view);
  else hide('gameover-bar');
}

/** 컨트롤러가 새 시야를 보낼 때마다 호출된다 */
export function handleUpdate({ view, events = [], paused = false, rematch = null }) {
  session.view = view;
  session.paused = Boolean(paused);
  session.rematch = rematch;

  if (view.gameId !== lastGameId) {
    lastGameId = view.gameId;
    resetForNewGame();
  }

  events.forEach((ev) => processEvent(view, ev));

  sync3DTable(view, {
    revealedUids: collectRevealedUids(events),
    onDrawArrive: () => session.view && updatePendingBox(session.view)
  });
  syncDice(view);
  syncSeatActors(view);
  playSeatEvents(view, events);
  updateHUD(view);
  renderModals(view);
}

/* ------------------------------ 버튼 연결 ------------------------------ */

export function bindGameUi() {
  bindPlaceModal();
  bindGuessModal();
  bindFlowUi();

  // 3D 보드 클릭 → 행동
  setIntents({
    onDeck: (color) => act({ type: 'draw', color }),
    onOpponentTile: (seat, uid) => {
      session.selectedUid = uid;
      session.decideDismissed = true; // 지목하는 동안 [턴 마치기] 버튼을 잠시 숨김
      openGuessModal(session.view, seat, uid);
    },
    onPenaltyTile: (uid) => act({ type: 'penaltyReveal', uid }),
    onToast: showToast
  });

  $('btn-continue-guess').addEventListener('click', () => {
    session.decideDismissed = true;
    showToast('상대방의 서 있는 타일을 터치해 계속 추리하세요!');
  });
  $('btn-stop-turn').addEventListener('click', () => act({ type: 'endTurn' }));

  $('btn-setup-ready-confirm').addEventListener('click', () => session.view && onSetupConfirm(session.view));

  $('btn-confirm-quick-rules').addEventListener('click', () => {
    hide('modal-quick-rules');
    if (session.view) renderModals(session.view);
  });

  $('btn-play-again').addEventListener('click', () => {
    if (!session.controller) return;
    if (session.controller.kind === 'online') {
      session.votedRematch = true;
      session.controller.rematch();
      if (session.view) renderGameOverBar(session.view);
    } else {
      hide('gameover-bar');
      session.controller.rematch();
    }
  });

  $('btn-gameover-lobby').addEventListener('click', leaveGame);
  $('btn-exit-game').addEventListener('click', leaveGame);
  $('btn-offline-exit').addEventListener('click', leaveGame);

  $('btn-toggle-log').addEventListener('click', () => $('log-panel').classList.toggle('hidden'));
  $('btn-close-log').addEventListener('click', () => hide('log-panel'));
  $('btn-open-rules').addEventListener('click', () => show('modal-rules'));
  $('btn-hud-rules').addEventListener('click', () => show('modal-rules'));
  $('btn-close-rules').addEventListener('click', () => hide('modal-rules'));
}
