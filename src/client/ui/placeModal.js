/**
 * 뽑은 타일을 내 줄에 놓는 모달.
 *  - PLACE_PENDING: 턴을 마칠 때. 일반 타일이든 조커든 같은 단계를 거친다
 *    (다른 사람이 단계 길이로 조커 여부를 추리하지 못하게 하기 위함).
 *  - PLACE_REVEALED_JOKER: 오답으로 공개된 조커 — 공식 룰대로 주인이 위치를 고른다.
 */
import { $, el, show, hide } from '../dom.js';
import { act } from '../session.js';
import { isMyTurn } from '../selectors.js';
import { createTileBadgeEl } from './format.js';

let selectedSlot = null;
let lastKey = '';

function renderSlots(view, joker) {
  const hand = view.players[view.mySeat].hand;
  const container = $('joker-slot-container');
  $('btn-confirm-joker').disabled = selectedSlot === null;
  container.replaceChildren();

  for (let i = 0; i <= hand.length; i++) {
    const chosen = selectedSlot === i;
    const btn = el(
      'button',
      chosen
        ? 'btn-game w-12 h-16 rounded-xl bg-amber-400 text-slate-950 font-black text-xl border-2 border-yellow-200 shadow-lg'
        : 'btn-game w-10 h-16 rounded-xl bg-slate-800/80 hover:bg-amber-500/30 text-amber-300 font-black text-lg border-2 border-dashed border-amber-400/60',
      chosen ? (joker.color === 'black' ? '검-' : '흰-') : '+'
    );
    btn.type = 'button';
    btn.addEventListener('click', () => {
      selectedSlot = i;
      renderSlots(view, joker);
    });
    container.appendChild(btn);
    if (i < hand.length) container.appendChild(createTileBadgeEl(hand[i]));
  }
}

function setJokerCopy(revealed) {
  $('joker-modal-title').textContent = revealed ? '공개된 조커 위치 선택' : "조커('-') 타일 위치 선택";
  $('joker-modal-badge').textContent = revealed ? '모두에게 공개됨' : '내 화면에서만 보임';
  $('joker-modal-desc').textContent = revealed
    ? '오답으로 조커가 공개되었습니다. 공식 룰대로 놓을 + 위치를 직접 고른 뒤 [줄에 넣기 (확정)]을 누르세요.'
    : "조커를 끼워 넣을 + 위치를 고른 뒤 [줄에 넣기 (확정)]을 누르세요. 확정 전까지 다른 플레이어 화면에는 움직임이 보이지 않습니다.";
}

/** 현재 단계에 맞는 모달만 열고 나머지는 닫는다 */
export function renderPlaceModal(view) {
  const pt = view.pendingTile;
  const mine = isMyTurn(view) && pt;
  const placing = mine && view.phase === 'PLACE_PENDING';
  const revealedJoker = mine && view.phase === 'PLACE_REVEALED_JOKER';

  if (!placing && !revealedJoker) {
    hide('modal-joker');
    hide('modal-commit-normal');
    lastKey = '';
    return;
  }

  const key = `${view.gameId}:${view.phase}:${pt.uid}`;
  if (key !== lastKey) {
    selectedSlot = null;
    lastKey = key;
  }

  if (revealedJoker || pt.value === 'JOKER') {
    hide('modal-commit-normal');
    setJokerCopy(Boolean(revealedJoker));
    renderSlots(view, pt);
    show('modal-joker');
    return;
  }

  // 일반 타일: 자동 정렬 확인
  hide('modal-joker');
  const isBlack = pt.color === 'black';
  const preview = $('commit-normal-tile-preview');
  preview.className = isBlack
    ? 'w-16 h-24 rounded-2xl bg-slate-800 text-white border-2 border-slate-500 flex items-center justify-center text-3xl font-black shadow-xl'
    : 'w-16 h-24 rounded-2xl bg-slate-100 text-slate-900 border-2 border-slate-400 flex items-center justify-center text-3xl font-black shadow-xl';
  preview.textContent = String(pt.value);
  show('modal-commit-normal');
}

export function bindPlaceModal() {
  $('btn-confirm-joker').addEventListener('click', () => {
    if (selectedSlot === null) return;
    const slot = selectedSlot;
    selectedSlot = null;
    hide('modal-joker');
    act({ type: 'place', slot });
  });
  $('btn-confirm-commit-normal').addEventListener('click', () => {
    hide('modal-commit-normal');
    act({ type: 'place' });
  });
}
