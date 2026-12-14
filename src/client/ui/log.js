import { $, el } from '../dom.js';
import { colorName, formatTile, valueLabel } from './format.js';

/** 엔진 이벤트를 사람이 읽는 로그 문장으로 바꾼다 (null이면 기록하지 않음) */
export function describeEvent(view, ev) {
  const nm = (seat) => view.players[seat]?.name ?? '?';
  switch (ev.type) {
    case 'newGame':
      return `게임이 시작되었습니다! (${view.players.length}인, 조커 ${view.config.includeJoker ? '포함' : '제외'})`;
    case 'setupChosen':
      return `${nm(ev.seat)}님이 검정 ${ev.black}장 · 흰색 ${ev.white}장을 골랐습니다.`;
    case 'setupDone':
      return '모든 플레이어가 준비를 마쳤습니다.';
    case 'roll':
      return `${nm(ev.seat)}님의 주사위: ${ev.value}`;
    case 'diceTie':
      return `동점(${ev.value}점) 발생! 다시 굴려주세요.`;
    case 'diceWinner':
      return `주사위 결과 ${nm(ev.seat)}님(${ev.value}점)이 선공입니다!`;
    case 'direction':
      return `진행 방향이 [${ev.dir === 1 ? '시계 방향' : '반시계 방향'}]으로 결정되었습니다.`;
    case 'draw':
      return `${nm(ev.seat)}님이 중앙 더미에서 ${colorName(ev.color)} 타일을 뽑았습니다.`;
    case 'guess': {
      const idx = view.players[ev.targetSeat]?.hand.findIndex((t) => t.uid === ev.targetUid) ?? -1;
      const where = idx >= 0 ? `${idx + 1}번 타일` : '타일';
      const label = ev.value === 'JOKER' ? '조커(-)' : ev.value;
      return ev.correct
        ? `✅ ${nm(ev.seat)} → ${nm(ev.targetSeat)}의 ${where} [${label}] 적중!`
        : `❌ ${nm(ev.seat)} → ${nm(ev.targetSeat)}의 ${where} [${label}] 실패!`;
    }
    case 'pendingRevealed':
      return `${nm(ev.seat)}님이 뽑은 타일(${formatTile(ev)})이 공개되었습니다.`;
    case 'jokerPlaced':
      return `${nm(ev.seat)}님이 공개된 조커를 ${ev.slot + 1}번째 자리에 놓았습니다.`;
    case 'penaltyReveal':
      return `${nm(ev.seat)}님이 자신의 타일(${colorName(ev.color)} ${valueLabel(ev.value)})을 공개했습니다.`;
    case 'stop':
      return `${nm(ev.seat)}님이 턴을 마쳤습니다.`;
    case 'eliminated':
      return `💀 ${nm(ev.seat)}님의 모든 타일이 공개되어 탈락했습니다!`;
    case 'gameover':
      return `🏆 ${nm(ev.winner)}님이 최종 승리했습니다! 남은 모든 패가 공개됩니다.`;
    default:
      return null;
  }
}

export function addLog(text) {
  const item = el('div', 'px-2.5 py-1.5 rounded-lg bg-slate-800/70 border border-slate-700/50 leading-snug', text);
  $('log-list').prepend(item);
}

export function clearLog() {
  $('log-list').replaceChildren();
}
