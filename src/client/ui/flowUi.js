/** 게임 흐름 UI: 주사위, 진행 방향, 게임 종료 바, 일시정지/연결 끊김 오버레이 */
import { $, el, show, hide, toggle } from '../dom.js';
import { session, act } from '../session.js';

/* -------------------------------- 주사위 -------------------------------- */

export function renderDiceControls(view) {
  const d = view.dice;
  const me = view.mySeat;
  const iRolled = d.rolls[me] !== null && !d.tie;

  const row = $('dice-scores-row');
  row.replaceChildren();
  view.players.forEach((p, i) => {
    const score = d.rolls[i];
    const chip = el('span', 'px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-600 text-slate-200 font-bold');
    chip.append(`${p.name}: `, el('b', 'text-amber-300', score !== null ? String(score) : '?'));
    row.appendChild(chip);
  });

  let text = '순서를 정하기 위해 3D 주사위를 굴려주세요!';
  if (d.tie) text = `동점(${Math.max(...d.rolls)}점) 발생! 다시 굴려주세요.`;
  else if (iRolled) text = '다른 플레이어를 기다리는 중...';
  $('dice-status-text').textContent = text;

  const btn = $('btn-roll-dice');
  btn.disabled = iRolled;
  show('dice-controls');
}

/* ------------------------------ 진행 방향 ------------------------------ */

export function renderDirectionModal(view) {
  const winner = view.dice.winner;
  if (winner !== view.mySeat) {
    hide('modal-direction');
    return;
  }
  const score = view.dice.rolls[winner];
  $('direction-winner-text').textContent = `${view.players[winner].name}님이 ${score}점으로 1등입니다! 진행 방향을 선택하세요.`;
  show('modal-direction');
}

/* ------------------------------ 게임 종료 ------------------------------ */

export function renderGameOverBar(view) {
  const mine = view.winner === view.mySeat;
  $('gameover-bar-label').textContent = mine ? '🏆 승리!' : `🏆 ${view.players[view.winner].name} 승리!`;

  const online = session.controller?.kind === 'online';
  const label = $('play-again-label');
  const btn = $('btn-play-again');
  if (online && session.rematch) {
    const { votes, needed } = session.rematch;
    label.textContent = session.votedRematch ? `다른 친구를 기다리는 중 (${votes}/${needed})` : `다시 하기 (${votes}/${needed})`;
    btn.disabled = session.votedRematch;
  } else {
    label.textContent = '다시 하기';
    btn.disabled = false;
  }
  show('gameover-bar');
}

/* ------------------------------ 오버레이 ------------------------------- */

export const renderPausedOverlay = (paused) => toggle('overlay-paused', paused);

export function showAnnouncement(text) {
  $('announcement-text').textContent = text;
  show('announcement-banner');
}


export function bindFlowUi() {
  $('btn-roll-dice').addEventListener('click', () => act({ type: 'rollDice' }));
  $('btn-dir-cw').addEventListener('click', () => {
    hide('modal-direction');
    act({ type: 'chooseDirection', dir: 1 });
  });
  $('btn-dir-ccw').addEventListener('click', () => {
    hide('modal-direction');
    act({ type: 'chooseDirection', dir: -1 });
  });
  $('btn-close-announcement').addEventListener('click', () => hide('announcement-banner'));
}
