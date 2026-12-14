/** 상단 HUD, 토스트, 정답/오답 배지, 콤보 말풍선 */
import { $, show, hide } from '../dom.js';
import { isMyTurn } from '../selectors.js';

const STEP_PILL_BASE = 'px-2.5 py-0.5 rounded-full text-[11px] transition-all';

function styleStepPill(id, label, status) {
  const el = $(id);
  if (!el) return;
  if (status === 'done') {
    el.textContent = `✓ ${label}`;
    el.className = `${STEP_PILL_BASE} font-bold bg-emerald-500/25 text-emerald-300 border border-emerald-400/50`;
  } else if (status === 'active') {
    el.textContent = label;
    el.className = `${STEP_PILL_BASE} font-black bg-amber-400 text-slate-950 border border-yellow-200 step-pill-active`;
  } else {
    el.textContent = label;
    el.className = `${STEP_PILL_BASE} font-semibold bg-slate-800/80 text-slate-500 border border-slate-700/60`;
  }
}

/** 안내 문구: [상단 배지, 설명] */
function describePhase(view) {
  const me = view.mySeat;
  const mine = isMyTurn(view);
  const cur = view.players[view.turnIndex];
  const who = cur.name;

  switch (view.phase) {
    case 'SETUP': {
      const stage = view.mySetup?.stage;
      const text = {
        choose: '처음 받을 타일의 색깔 구성(검정/흰색 장수)을 고르세요.',
        joker: '받은 조커를 놓을 위치를 고르세요.',
        review: '내 패를 확인하고 [준비 완료]를 누르세요.',
        ready: '다른 플레이어를 기다리는 중입니다...'
      }[stage];
      return ['게임 준비 단계', text || '게임을 준비하는 중입니다...'];
    }
    case 'DICE':
      return ['순서 정하기', '3D 주사위를 굴려 선공을 정합니다.'];
    case 'DIRECTION': {
      const winner = view.players[view.dice.winner];
      return ['방향 선택', view.dice.winner === me ? '1등입니다! 진행 방향을 선택하세요.' : `${winner.name}님이 진행 방향을 고르는 중...`];
    }
    case 'GAMEOVER': {
      const winner = view.players[view.winner];
      return view.winner === me
        ? ['🏆 승리했습니다!', '마지막까지 살아남아 모든 상대의 코드를 해독했습니다! 숨겨둔 모든 패가 공개됩니다.']
        : [`🏆 ${winner.name} 승리!`, '마지막까지 숨겨둔 승자의 모든 패가 공개되었습니다.'];
    }
    default:
  }

  const badge = mine ? '⭐ 내 차례입니다' : `${who}의 차례`;
  switch (view.phase) {
    case 'DRAW':
      return [badge, mine ? '① 중앙 더미에서 검은색 또는 흰색 타일 1개를 터치해 뽑으세요.' : `${who}의 차례 — 중앙 더미에서 타일 뽑는 중...`];
    case 'GUESS':
      return [badge, mine ? '② 상대방의 서 있는 타일을 터치해 숫자를 추리하세요.' : `${who}의 차례 — 상대방의 타일을 추리하는 중...`];
    case 'DECIDE':
      return [badge, mine ? '③ 상대방의 서 있는 타일을 터치해 계속 추리하거나, [턴 마치기]를 눌러 패를 정리하세요.' : `${who}의 차례 — 계속 추리할지 고민하는 중...`];
    case 'PLACE_PENDING':
      return [badge, mine ? '뽑은 타일을 내 줄에 놓으세요.' : `${who}님이 뽑은 타일을 줄에 배치하고 있습니다...`];
    case 'PLACE_REVEALED_JOKER':
      return [badge, mine ? '공개된 조커를 놓을 위치를 고르세요.' : `${who}님이 공개된 조커의 위치를 고르는 중...`];
    case 'PENALTY_REVEAL':
      return [badge, mine ? '오답! 공개할 내 서 있는 타일 1개를 터치하세요.' : `${who}님이 공개할 타일을 고르는 중...`];
    default:
      return [badge, ''];
  }
}

export function updateHUD(view) {
  $('hud-deck-counts').textContent = `검정 ${view.deckCounts.black} • 흰색 ${view.deckCounts.white}`;

  const myAction = isMyTurn(view) && ['DRAW', 'GUESS', 'DECIDE'].includes(view.phase);
  const steps = $('hud-turn-steps');
  steps.classList.toggle('hidden', !myAction);
  steps.classList.toggle('flex', myAction);
  $('btn-stop-turn').classList.toggle('btn-pulse-gold', isMyTurn(view) && view.phase === 'DECIDE');

  if (myAction) {
    const status = { DRAW: ['active', 'upcoming', 'upcoming'], GUESS: ['done', 'active', 'upcoming'], DECIDE: ['done', 'done', 'active'] }[view.phase];
    styleStepPill('step-pill-1', '① 타일 뽑기', status[0]);
    styleStepPill('step-pill-2', '② 숫자 추리', status[1]);
    styleStepPill('step-pill-3', '③ 계속 / 멈추기', status[2]);
  }

  const [badge, instruction] = describePhase(view);
  $('hud-turn-badge').textContent = badge;
  $('hud-instruction').textContent = instruction;

  // 진행 방향 배지는 멀티에서 방향이 정해진 뒤에만
  const dir = $('hud-direction-badge');
  const dirKnown = view.config.mode === 'multi' && !['SETUP', 'DICE', 'DIRECTION'].includes(view.phase);
  dir.classList.toggle('hidden', !dirKnown);
  if (dirKnown) dir.textContent = view.turnDirection === 1 ? '↻ 시계 방향' : '↺ 반시계 방향';
}

/* ------------------------------ 토스트/배지 ------------------------------ */

let toastTimer = null;
export function showToast(msg) {
  const el = $('game-toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
}

let verdictTimer = null;
export function showVerdictBadge(isSuccess, text) {
  const el = $('verdict-badge');
  const base = 'fixed top-1/2 left-1/2 z-40 pointer-events-none px-7 py-4 rounded-3xl font-black text-2xl sm:text-3xl shadow-2xl border-2 tracking-tight animate-verdict';
  // 연속으로 나와도 애니메이션이 다시 재생되도록 한 번 리셋한다
  el.className = 'hidden';
  void el.offsetWidth;
  el.className = `${base} ${isSuccess ? 'bg-emerald-500 text-slate-950 border-emerald-200' : 'bg-rose-600 text-white border-rose-300'}`;
  el.textContent = text;
  clearTimeout(verdictTimer);
  verdictTimer = setTimeout(() => el.classList.add('hidden'), 1700);
}

/* ------------------------------ 콤보 말풍선 ------------------------------ */

let comboHideTimer = null;

export function showComboBubble(playerName, combo) {
  clearTimeout(comboHideTimer);
  const wrap = $('combo-bubble-wrap');
  const inner = $('combo-bubble-inner');

  let c1 = '#FEF08A';
  let c2 = '#FACC15';
  let sub = '연속 적중!';
  if (combo === 3) { c1 = '#FDBA74'; c2 = '#F97316'; sub = '천재 추리!'; }
  else if (combo === 4) { c1 = '#FCA5A5'; c2 = '#EF4444'; sub = '멈출 수 없어!'; }
  else if (combo >= 5) { c1 = '#F0ABFC'; c2 = '#D946EF'; sub = '신들린 추리!!'; }

  $('comic-grad-stop-1').setAttribute('stop-color', c1);
  $('comic-grad-stop-2').setAttribute('stop-color', c2);
  $('combo-player-tag').textContent = playerName;
  $('combo-count-text').textContent = `${combo} COMBO!`;
  $('combo-sub-text').textContent = sub;

  show('combo-bubble-wrap');
  wrap.style.transform = combo >= 5 ? 'scale(1.12)' : 'scale(1)';
  inner.classList.remove('animate-comic-pop', 'animate-comic-exit');
  void inner.offsetWidth;
  inner.classList.add('animate-comic-pop');
}

export function showComboEnd() {
  $('comic-grad-stop-1').setAttribute('stop-color', '#CBD5E1');
  $('comic-grad-stop-2').setAttribute('stop-color', '#64748B');
  $('combo-count-text').textContent = 'COMBO END';
  $('combo-sub-text').textContent = '아쉬워요!';
  show('combo-bubble-wrap');
  clearTimeout(comboHideTimer);
  comboHideTimer = setTimeout(() => hideComboBubble(false), 1100);
}

export function hideComboBubble(immediate) {
  clearTimeout(comboHideTimer);
  const wrap = $('combo-bubble-wrap');
  const inner = $('combo-bubble-inner');
  if (immediate || wrap.classList.contains('hidden')) {
    hide('combo-bubble-wrap');
    return;
  }
  inner.classList.remove('animate-comic-pop');
  inner.classList.add('animate-comic-exit');
  comboHideTimer = setTimeout(() => {
    hide('combo-bubble-wrap');
    inner.classList.remove('animate-comic-exit');
  }, 320);
}
