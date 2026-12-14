/**
 * AI 봇의 의사결정. 상태 전체(`state`)를 받지만 **자기 좌석이 볼 수 있는 정보만** 사용한다:
 * 내 패 전체, 내가 뽑은 타일, 모두에게 공개된 타일.
 */
import { PHASE, JOKER, MAX_NUMBER } from './engine.js';

const tileKey = (t) => `${t.color}_${t.value}`;

/** 내가 아는 타일 (내 패 + 내 뽑은 타일 + 공개된 모든 타일) */
function knownTiles(state, seat) {
  const known = new Set();
  state.players[seat].hand.forEach((t) => known.add(tileKey(t)));
  if (state.pendingTile && state.turnIndex === seat) known.add(tileKey(state.pendingTile));
  state.players.forEach((p) =>
    p.hand.forEach((t) => {
      if (t.revealed) known.add(tileKey(t));
    })
  );
  return known;
}

function listTargets(state, seat) {
  const out = [];
  state.players.forEach((p, pIdx) => {
    if (pIdx === seat || p.eliminated) return;
    p.hand.forEach((t, tIdx) => {
      if (!t.revealed) out.push({ pIdx, tIdx });
    });
  });
  return out;
}

function chooseGuess(state, seat) {
  const rng = state.rng;
  const target = rng.pick(listTargets(state, seat));
  const hand = state.players[target.pIdx].hand;
  const tile = hand[target.tIdx];
  const known = knownTiles(state, seat);

  // 좌우로 가장 가까운 "공개된 일반 타일"이 숫자 범위를 좁혀 준다.
  let minVal = 0;
  let maxVal = MAX_NUMBER;
  for (let i = target.tIdx - 1; i >= 0; i--) {
    if (hand[i].revealed && hand[i].value !== JOKER) {
      minVal = hand[i].value;
      break;
    }
  }
  for (let i = target.tIdx + 1; i < hand.length; i++) {
    if (hand[i].revealed && hand[i].value !== JOKER) {
      maxVal = hand[i].value;
      break;
    }
  }

  const possible = [];
  for (let v = minVal; v <= maxVal; v++) {
    if (!known.has(`${tile.color}_${v}`)) possible.push(v);
  }
  if (state.config.includeJoker && !known.has(`${tile.color}_${JOKER}`) && rng.next() < 0.15) {
    possible.push(JOKER);
  }
  const value = possible.length > 0 ? rng.pick(possible) : rng.int(MAX_NUMBER + 1);
  return { type: 'guess', targetUid: tile.uid, value };
}

/**
 * 좌석 `seat`의 봇이 지금 할 행동을 결정한다.
 * @returns {{type:string}} engine.applyAction()에 넣을 행동
 */
export function decide(state, seat) {
  const rng = state.rng;
  const me = state.players[seat];

  switch (state.phase) {
    case PHASE.SETUP: {
      if (me.setup.stage === 'choose') {
        return { type: 'chooseInitial', blackCount: rng.int(state.config.initialCount + 1) };
      }
      if (me.setup.stage === 'joker') {
        return { type: 'placeSetupJoker', slot: rng.int(me.hand.length + 1) };
      }
      return { type: 'setupReady' };
    }
    case PHASE.DICE:
      return { type: 'rollDice' };
    case PHASE.DIRECTION:
      return { type: 'chooseDirection', dir: rng.next() < 0.5 ? 1 : -1 };
    case PHASE.DRAW: {
      const colors = ['black', 'white'].filter((c) => state.decks[c].length > 0);
      return { type: 'draw', color: rng.pick(colors) };
    }
    case PHASE.GUESS:
      return chooseGuess(state, seat);
    case PHASE.DECIDE:
      // 맞힌 뒤 45% 확률로 계속 추리, 아니면 멈춘다.
      return rng.next() < 0.45 ? chooseGuess(state, seat) : { type: 'endTurn' };
    case PHASE.PLACE_PENDING:
    case PHASE.PLACE_REVEALED_JOKER:
      return { type: 'place', slot: rng.int(me.hand.length + 1) };
    case PHASE.PENALTY_REVEAL: {
      const hidden = me.hand.filter((t) => !t.revealed);
      return { type: 'penaltyReveal', uid: rng.pick(hidden).uid };
    }
    default:
      return null;
  }
}
