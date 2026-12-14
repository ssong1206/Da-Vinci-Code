import { $, el, show, hide, isVisible } from '../dom.js';
import { session, act } from '../session.js';
import { colorName } from './format.js';

/** 상대 타일 하나를 골라 숫자를 추리하는 모달 */
export function openGuessModal(view, targetSeat, uid) {
  const target = view.players[targetSeat];
  const idx = target.hand.findIndex((t) => t.uid === uid);
  const tile = target.hand[idx];

  $('guess-target-info').textContent = `${target.name}의 왼쪽에서 ${idx + 1}번째 [${colorName(tile.color)}] 타일`;

  const grid = $('guess-number-grid');
  grid.replaceChildren();
  const options = Array.from({ length: 12 }, (_, n) => n);
  if (view.config.includeJoker) options.push('JOKER');

  options.forEach((value) => {
    const isJoker = value === 'JOKER';
    const btn = el(
      'button',
      isJoker
        ? 'btn-game col-span-4 py-3 rounded-xl bg-amber-500/20 hover:bg-amber-500 hover:text-slate-950 text-amber-300 border border-amber-400/50 font-black text-sm'
        : 'btn-game py-3 rounded-xl bg-slate-800 hover:bg-indigo-600 text-white border border-slate-600 font-black text-base',
      isJoker ? '조커 (-)' : String(value)
    );
    btn.type = 'button';
    btn.addEventListener('click', () => {
      hide('modal-guess');
      session.selectedUid = null;
      act({ type: 'guess', targetUid: uid, value });
    });
    grid.appendChild(btn);
  });

  show('modal-guess');
}

export function closeGuessModal() {
  if (isVisible('modal-guess')) hide('modal-guess');
  session.selectedUid = null;
  // 취소하면 [계속 추리하기]/[턴 마치기] 버튼이 다시 보인다
  // (원본은 취소 후에도 버튼이 사라져 턴을 마칠 수 없었다)
  session.decideDismissed = false;
}

export function bindGuessModal() {
  $('btn-cancel-guess').addEventListener('click', closeGuessModal);
}
