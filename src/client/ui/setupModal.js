/**
 * 게임 준비 모달 (SETUP 단계)
 *  1) choose: 처음 받을 타일의 검정/흰색 구성을 직접 고른다 (공식 룰)
 *  2) joker : 조커를 받았다면 내 줄에서 놓을 위치를 고른다 (나에게만 보임)
 *  3) review: 내 패를 확인하고 준비 완료
 */
import { $, el, show, hide } from '../dom.js';
import { act } from '../session.js';
import { createTileBadgeEl } from './format.js';

let jokerSlot = null;
let lastKey = '';

export function resetSetupModal() {
  jokerSlot = null;
  lastKey = '';
  const btn = $('btn-setup-ready-confirm');
  btn.disabled = false;
  btn.textContent = '준비 완료';
}

function slotButton(chosen, jokerColor, onClick) {
  const btn = el(
    'button',
    chosen
      ? 'btn-game w-12 h-16 rounded-xl bg-amber-400 text-slate-950 font-black text-xl border-2 border-yellow-200 shadow-lg'
      : 'btn-game w-10 h-16 rounded-xl bg-slate-800/80 hover:bg-amber-500/30 text-amber-300 font-black text-lg border-2 border-dashed border-amber-400/60',
    chosen ? (jokerColor === 'black' ? '검-' : '흰-') : '+'
  );
  btn.type = 'button';
  btn.addEventListener('click', onClick);
  return btn;
}

export function renderSetupModal(view) {
  const me = view.players[view.mySeat];
  const stage = view.mySetup.stage;
  const total = view.config.initialCount;

  // 단계가 바뀌면 선택값 초기화
  const key = `${view.gameId}:${stage}:${me.hand.length}`;
  if (key !== lastKey) {
    jokerSlot = null;
    lastKey = key;
  }

  const done = view.players.filter((p) => p.setupStage === 'ready').length;
  $('setup-ready-progress').textContent = `준비 중... ${done}/${view.players.length} 완료`;

  const choose = $('setup-choose');
  const tiles = $('setup-tiles-container');
  const jokerHint = $('setup-joker-hint');
  const confirm = $('btn-setup-ready-confirm');
  const desc = $('setup-ready-desc');

  choose.classList.toggle('hidden', stage !== 'choose');
  tiles.classList.toggle('hidden', stage === 'choose');
  jokerHint.classList.toggle('hidden', stage !== 'joker');
  confirm.classList.toggle('hidden', stage === 'choose');

  if (stage === 'choose') {
    desc.textContent = '2~3인은 4장, 4인은 3장을 받습니다. 어떤 색을 몇 장 받을지 직접 정하세요.';
    $('setup-choose-desc').textContent =
      `남은 더미 — 검정 ${view.deckCounts.black}장 · 흰색 ${view.deckCounts.white}장. 한 번 고르면 바꿀 수 없습니다.`;
    const wrap = $('setup-choose-buttons');
    // 봇이 고를 때마다 view가 갱신되므로, 버튼 상태가 실제로 바뀔 때만 다시 그린다
    // (클릭 도중 버튼이 교체되어 클릭이 사라지는 것을 막는다)
    const sig = `${view.gameId}:${view.deckCounts.black}:${view.deckCounts.white}`;
    if (wrap.dataset.sig === sig) return;
    wrap.dataset.sig = sig;
    wrap.replaceChildren();
    for (let black = total; black >= 0; black--) {
      const white = total - black;
      const available = view.deckCounts.black >= black && view.deckCounts.white >= white;
      const btn = el(
        'button',
        'btn-game py-3 rounded-xl bg-slate-800 hover:bg-indigo-600 disabled:opacity-35 disabled:cursor-not-allowed text-white border border-slate-600 font-black text-sm leading-tight'
      );
      btn.type = 'button';
      btn.disabled = !available;
      btn.append(el('span', 'block text-slate-300', `검정 ${black}`), el('span', 'block text-slate-100', `흰색 ${white}`));
      btn.addEventListener('click', () => act({ type: 'chooseInitial', blackCount: black }));
      wrap.appendChild(btn);
    }
    return;
  }

  tiles.replaceChildren();

  if (stage === 'joker') {
    desc.textContent = '조커를 받았습니다! 놓을 위치를 고르세요.';
    const joker = view.mySetup.pendingJokers[0];
    confirm.textContent = '조커 위치 확정';
    confirm.disabled = jokerSlot === null;
    for (let i = 0; i <= me.hand.length; i++) {
      tiles.appendChild(slotButton(jokerSlot === i, joker.color, () => {
        jokerSlot = i;
        renderSetupModal(view);
      }));
      if (i < me.hand.length) tiles.appendChild(createTileBadgeEl(me.hand[i]));
    }
    return;
  }

  // review / ready
  desc.textContent = '처음 받은 패를 확인한 뒤 준비 완료를 눌러주세요.';
  me.hand.forEach((t) => tiles.appendChild(createTileBadgeEl(t)));
  confirm.disabled = stage === 'ready';
  confirm.textContent = stage === 'ready' ? '다른 플레이어 대기 중...' : '준비 완료';
}

/** [조커 위치 확정] / [준비 완료] 버튼 */
export function onSetupConfirm(view) {
  const stage = view.mySetup?.stage;
  if (stage === 'joker') {
    if (jokerSlot === null) return;
    const slot = jokerSlot;
    jokerSlot = null;
    act({ type: 'placeSetupJoker', slot });
  } else if (stage === 'review') {
    act({ type: 'setupReady' });
  }
}

export const hideSetupModal = () => hide('modal-setup-ready');
export const showSetupModal = () => show('modal-setup-ready');
