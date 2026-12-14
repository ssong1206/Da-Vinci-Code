/**
 * 다빈치코드 게임 엔진 (순수 로직 — DOM/Three.js/네트워크에 의존하지 않는다).
 *
 * 브라우저(싱글 플레이)와 Node 서버(멀티플레이)가 같은 파일을 import 한다.
 * 상태는 서버/로컬 컨트롤러만 가지고 있고, 클라이언트에는 `makeView()`로 만든
 * "자기 좌석 기준 시야"만 전달한다 (상대의 숨겨진 타일 숫자는 절대 포함되지 않는다).
 *
 * 공식 룰 대비 이 구현의 선택:
 *  - 초기 패의 흑/백 구성은 플레이어가 직접 고른다 (`chooseInitial`).
 *  - 오답으로 공개된 조커의 위치는 주인이 고른다 (`PLACE_REVEALED_JOKER`).
 *  - 턴 종료 시 뽑은 타일은 일반/조커 모두 같은 `PLACE_PENDING` 단계를 거쳐
 *    다른 플레이어가 조커 여부를 타이밍으로 추론할 수 없게 한다.
 */
import { createRng } from './rng.js';

export const PHASE = Object.freeze({
  SETUP: 'SETUP',
  DICE: 'DICE',
  DIRECTION: 'DIRECTION',
  DRAW: 'DRAW',
  GUESS: 'GUESS',
  DECIDE: 'DECIDE',
  PLACE_PENDING: 'PLACE_PENDING',
  PLACE_REVEALED_JOKER: 'PLACE_REVEALED_JOKER',
  PENALTY_REVEAL: 'PENALTY_REVEAL',
  GAMEOVER: 'GAMEOVER'
});

export const JOKER = 'JOKER';
export const MAX_NUMBER = 11;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;

/** 인원수별 초기 패 장수 (2~3인: 4장, 4인: 3장) */
export function initialCount(playerCount) {
  return playerCount === 4 ? 3 : 4;
}

/** 일반 타일 정렬: 숫자 오름차순, 같은 숫자면 검정이 왼쪽 */
export function compareNormalTiles(a, b) {
  if (a.value !== b.value) return a.value - b.value;
  if (a.color === b.color) return 0;
  return a.color === 'black' ? -1 : 1;
}

/**
 * 기존 조커 위치는 유지한 채, 일반 타일을 올바른 오름차순 위치에 끼워 넣는다.
 * @returns {number} 삽입된 인덱스
 */
export function insertNormalTileIntoHand(hand, tile) {
  let insertIdx = hand.length;
  for (let i = 0; i < hand.length; i++) {
    if (hand[i].value === JOKER) continue;
    if (compareNormalTiles(tile, hand[i]) < 0) {
      insertIdx = i;
      break;
    }
  }
  hand.splice(insertIdx, 0, tile);
  return insertIdx;
}

function makeDeck(color, includeJoker, rng) {
  const deck = [];
  for (let n = 0; n <= MAX_NUMBER; n++) deck.push({ color, value: n, revealed: false });
  if (includeJoker) deck.push({ color, value: JOKER, revealed: false });
  return rng.shuffle(deck);
}

/**
 * 새 게임 상태를 만든다. 모든 플레이어는 SETUP 단계(흑/백 선택)에서 시작한다.
 * @param {{ players: {name:string,isAI?:boolean,avatar?:string|null}[], includeJoker?:boolean,
 *           mode?:'single'|'multi', seed?:number }} opts
 */
export function createGame({ players, includeJoker = true, mode = 'single', seed }) {
  if (!Array.isArray(players) || players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
    throw new Error(`플레이어는 ${MIN_PLAYERS}~${MAX_PLAYERS}명이어야 합니다.`);
  }
  const rng = createRng(seed);
  const black = makeDeck('black', includeJoker, rng);
  const white = makeDeck('white', includeJoker, rng);

  // uid는 셔플 이후에 부여한다 — 그래야 uid만으로 숫자를 추측할 수 없다.
  [...black, ...white].forEach((tile, i) => {
    tile.uid = `t${i}`;
  });

  return {
    gameId: `g${rng.seed.toString(36)}`,
    config: { includeJoker: Boolean(includeJoker), mode, initialCount: initialCount(players.length) },
    rng,
    phase: PHASE.SETUP,
    players: players.map((p, i) => ({
      id: `p${i}`,
      name: p.name,
      avatar: p.avatar ?? null, // 화면 연출용 동물 캐릭터 id (규칙과 무관)
      isAI: Boolean(p.isAI),
      away: false,
      eliminated: false,
      hand: [],
      setup: { stage: 'choose', pendingJokers: [] }
    })),
    decks: { black, white },
    turnIndex: 0,
    turnDirection: 1,
    turnCombo: 0,
    pendingTile: null,
    dice: null,
    winner: null
  };
}

/* ------------------------------------------------------------------ */
/* 내부 유틸                                                            */
/* ------------------------------------------------------------------ */

const fail = (error) => ({ ok: false, error, events: [] });

function isValidSlot(slot, hand) {
  return Number.isInteger(slot) && slot >= 0 && slot <= hand.length;
}

function findTile(state, uid) {
  for (let seat = 0; seat < state.players.length; seat++) {
    const idx = state.players[seat].hand.findIndex((t) => t.uid === uid);
    if (idx !== -1) return { seat, idx, tile: state.players[seat].hand[idx] };
  }
  return null;
}

function checkElimination(state, seat, events) {
  const p = state.players[seat];
  if (!p.eliminated && p.hand.length > 0 && p.hand.every((t) => t.revealed)) {
    p.eliminated = true;
    events.push({ type: 'eliminated', seat });
  }
}

/** 한 명만 남았으면 게임을 끝낸다. 끝났으면 true */
function checkWin(state, events) {
  const alive = state.players
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => !p.eliminated);
  if (alive.length > 1) return false;

  const winner = alive.length === 1 ? alive[0].i : state.turnIndex;
  state.phase = PHASE.GAMEOVER;
  state.winner = winner;

  // 승자가 턴 도중 뽑아 둔 타일이 있으면 손패에 넣는다.
  if (state.pendingTile) {
    const pt = state.pendingTile;
    state.pendingTile = null;
    const hand = state.players[state.turnIndex].hand;
    if (pt.value === JOKER) hand.push(pt);
    else insertNormalTileIntoHand(hand, pt);
  }
  // 승자의 숨겨진 타일을 모두 공개한다.
  const revealedUids = [];
  state.players[winner].hand.forEach((t) => {
    if (!t.revealed) {
      t.revealed = true;
      revealedUids.push(t.uid);
    }
  });
  events.push({ type: 'gameover', winner, revealedUids });
  return true;
}

function beginTurn(state, events) {
  state.pendingTile = null;
  state.turnCombo = 0;
  const deckEmpty = state.decks.black.length === 0 && state.decks.white.length === 0;
  state.phase = deckEmpty ? PHASE.GUESS : PHASE.DRAW;
  events.push({ type: 'turn', seat: state.turnIndex, deckEmpty });
}

function nextTurn(state, events) {
  const n = state.players.length;
  for (let step = 1; step <= n; step++) {
    const cand = (((state.turnIndex + step * state.turnDirection) % n) + n) % n;
    if (!state.players[cand].eliminated) {
      state.turnIndex = cand;
      break;
    }
  }
  beginTurn(state, events);
}

function startDice(state, events) {
  state.phase = PHASE.DICE;
  state.dice = { rolls: state.players.map(() => null), tie: false, round: 1, winner: null };
  events.push({ type: 'diceStart' });
}

function finishSetup(state, events) {
  events.push({ type: 'setupDone' });
  if (state.config.mode === 'multi') {
    startDice(state, events);
  } else {
    state.turnIndex = 0;
    beginTurn(state, events);
  }
}

/* ------------------------------------------------------------------ */
/* 행동 처리기 — 오류 문자열을 반환하거나, 성공이면 null                     */
/* ------------------------------------------------------------------ */

const HANDLERS = {
  /** 초기 패의 흑/백 구성을 고른다 */
  chooseInitial(state, seat, action, events) {
    if (state.phase !== PHASE.SETUP) return '준비 단계가 아닙니다.';
    const p = state.players[seat];
    if (p.setup.stage !== 'choose') return '이미 초기 패를 받았습니다.';
    const total = state.config.initialCount;
    const black = action.blackCount;
    if (!Number.isInteger(black) || black < 0 || black > total) return '잘못된 선택입니다.';
    const white = total - black;
    if (state.decks.black.length < black || state.decks.white.length < white) {
      return '더미에 타일이 부족합니다.';
    }
    const drawn = [];
    for (let i = 0; i < black; i++) drawn.push(state.decks.black.pop());
    for (let i = 0; i < white; i++) drawn.push(state.decks.white.pop());
    p.hand = drawn.filter((t) => t.value !== JOKER).sort(compareNormalTiles);
    p.setup.pendingJokers = drawn.filter((t) => t.value === JOKER);
    p.setup.stage = p.setup.pendingJokers.length > 0 ? 'joker' : 'review';
    events.push({ type: 'setupChosen', seat, black, white });
    return null;
  },

  /** 처음 받은 조커의 위치를 고른다 (본인에게만 보이는 단계) */
  placeSetupJoker(state, seat, action) {
    if (state.phase !== PHASE.SETUP) return '준비 단계가 아닙니다.';
    const p = state.players[seat];
    if (p.setup.stage !== 'joker') return '배치할 조커가 없습니다.';
    if (!isValidSlot(action.slot, p.hand)) return '잘못된 위치입니다.';
    p.hand.splice(action.slot, 0, p.setup.pendingJokers.shift());
    if (p.setup.pendingJokers.length === 0) p.setup.stage = 'review';
    return null;
  },

  /** 내 패를 확인했다 */
  setupReady(state, seat, action, events) {
    if (state.phase !== PHASE.SETUP) return '준비 단계가 아닙니다.';
    const p = state.players[seat];
    if (p.setup.stage !== 'review') return '아직 준비할 수 없습니다.';
    p.setup.stage = 'ready';
    events.push({ type: 'setupReady', seat });
    if (state.players.every((pl) => pl.setup.stage === 'ready')) finishSetup(state, events);
    return null;
  },

  rollDice(state, seat, action, events) {
    if (state.phase !== PHASE.DICE) return '주사위 단계가 아닙니다.';
    const d = state.dice;
    if (d.tie) {
      d.rolls = d.rolls.map(() => null);
      d.tie = false;
      d.round += 1;
    }
    if (d.rolls[seat] !== null) return '이미 주사위를 굴렸습니다.';
    const value = state.rng.int(6) + 1;
    d.rolls[seat] = value;
    events.push({ type: 'roll', seat, value });
    if (d.rolls.some((v) => v === null)) return null;

    const max = Math.max(...d.rolls);
    const winners = d.rolls.map((v, i) => (v === max ? i : -1)).filter((i) => i !== -1);
    if (winners.length > 1) {
      d.tie = true;
      events.push({ type: 'diceTie', value: max });
      return null;
    }
    d.winner = winners[0];
    state.turnIndex = winners[0];
    state.phase = PHASE.DIRECTION;
    events.push({ type: 'diceWinner', seat: winners[0], value: max });
    return null;
  },

  chooseDirection(state, seat, action, events) {
    if (state.phase !== PHASE.DIRECTION) return '방향 선택 단계가 아닙니다.';
    if (seat !== state.dice.winner) return '1등 플레이어만 방향을 정할 수 있습니다.';
    if (action.dir !== 1 && action.dir !== -1) return '잘못된 방향입니다.';
    state.turnDirection = action.dir;
    events.push({ type: 'direction', seat, dir: action.dir });
    beginTurn(state, events);
    return null;
  },

  draw(state, seat, action, events) {
    if (state.phase !== PHASE.DRAW) return '타일을 뽑을 단계가 아닙니다.';
    if (seat !== state.turnIndex) return '내 차례가 아닙니다.';
    if (action.color !== 'black' && action.color !== 'white') return '잘못된 더미입니다.';
    const deck = state.decks[action.color];
    if (deck.length === 0) return '그 더미는 비어 있습니다.';
    state.pendingTile = deck.pop();
    state.phase = PHASE.GUESS;
    events.push({ type: 'draw', seat, color: action.color });
    return null;
  },

  guess(state, seat, action, events) {
    if (state.phase !== PHASE.GUESS && state.phase !== PHASE.DECIDE) return '추리할 단계가 아닙니다.';
    if (seat !== state.turnIndex) return '내 차례가 아닙니다.';

    const found = findTile(state, action.targetUid);
    if (!found) return '존재하지 않는 타일입니다.';
    if (found.seat === seat) return '내 타일은 추리할 수 없습니다.';
    if (state.players[found.seat].eliminated || found.tile.revealed) return '이미 공개된 타일입니다.';

    const value = action.value;
    const okNumber = Number.isInteger(value) && value >= 0 && value <= MAX_NUMBER;
    const okJoker = value === JOKER && state.config.includeJoker;
    if (!okNumber && !okJoker) return '잘못된 숫자입니다.';

    const target = found.tile;
    const attacker = state.players[seat];
    const base = { type: 'guess', seat, targetSeat: found.seat, targetUid: target.uid, value, color: target.color };

    if (target.value === value) {
      target.revealed = true;
      state.turnCombo += 1;
      events.push({ ...base, correct: true, combo: state.turnCombo });
      checkElimination(state, found.seat, events);
      if (checkWin(state, events)) return null;
      state.phase = PHASE.DECIDE;
      return null;
    }

    // ---- 오답 ----
    const hadCombo = state.turnCombo >= 2;
    state.turnCombo = 0;
    events.push({ ...base, correct: false, hadCombo });

    const pt = state.pendingTile;
    if (pt) {
      pt.revealed = true;
      if (pt.value === JOKER) {
        // 공식 룰: 공개된 조커의 위치는 주인이 정한다.
        state.phase = PHASE.PLACE_REVEALED_JOKER;
        events.push({ type: 'pendingRevealed', seat, color: pt.color, value: pt.value, uid: pt.uid });
        return null;
      }
      state.pendingTile = null;
      insertNormalTileIntoHand(attacker.hand, pt);
      events.push({ type: 'pendingRevealed', seat, color: pt.color, value: pt.value, uid: pt.uid });
      checkElimination(state, seat, events);
      if (!checkWin(state, events)) nextTurn(state, events);
      return null;
    }

    // 더미가 비어 뽑은 타일이 없으면 내 숨겨진 타일 1개를 직접 공개한다.
    if (attacker.hand.some((t) => !t.revealed)) {
      state.phase = PHASE.PENALTY_REVEAL;
    } else {
      nextTurn(state, events);
    }
    return null;
  },

  /** 맞힌 뒤 멈춘다 (뽑은 타일 배치 단계로 이동) */
  endTurn(state, seat, action, events) {
    if (state.phase !== PHASE.DECIDE) return '지금은 턴을 마칠 수 없습니다.';
    if (seat !== state.turnIndex) return '내 차례가 아닙니다.';
    events.push({ type: 'stop', seat });
    if (state.pendingTile) {
      // 일반/조커 구분 없이 같은 단계를 거친다 (타이밍 추론 방지).
      state.phase = PHASE.PLACE_PENDING;
    } else {
      nextTurn(state, events);
    }
    return null;
  },

  /** 뽑은 타일을 내 줄에 놓는다. 조커일 때만 slot이 의미를 가진다. */
  place(state, seat, action, events) {
    if (seat !== state.turnIndex) return '내 차례가 아닙니다.';
    const pt = state.pendingTile;
    const hand = state.players[seat].hand;

    if (state.phase === PHASE.PLACE_PENDING) {
      if (!pt) return '놓을 타일이 없습니다.';
      if (pt.value === JOKER) {
        if (!isValidSlot(action.slot, hand)) return '잘못된 위치입니다.';
        hand.splice(action.slot, 0, pt);
      } else {
        insertNormalTileIntoHand(hand, pt);
      }
      state.pendingTile = null;
      events.push({ type: 'placed', seat });
      nextTurn(state, events);
      return null;
    }

    if (state.phase === PHASE.PLACE_REVEALED_JOKER) {
      if (!pt || pt.value !== JOKER) return '놓을 조커가 없습니다.';
      if (!isValidSlot(action.slot, hand)) return '잘못된 위치입니다.';
      hand.splice(action.slot, 0, pt);
      state.pendingTile = null;
      events.push({ type: 'jokerPlaced', seat, slot: action.slot, uid: pt.uid });
      checkElimination(state, seat, events);
      if (!checkWin(state, events)) nextTurn(state, events);
      return null;
    }
    return '타일을 놓을 단계가 아닙니다.';
  },

  /** 더미가 빈 뒤 오답: 내 숨겨진 타일 1개를 공개 */
  penaltyReveal(state, seat, action, events) {
    if (state.phase !== PHASE.PENALTY_REVEAL) return '공개할 단계가 아닙니다.';
    if (seat !== state.turnIndex) return '내 차례가 아닙니다.';
    const tile = state.players[seat].hand.find((t) => t.uid === action.uid);
    if (!tile) return '내 타일이 아닙니다.';
    if (tile.revealed) return '이미 공개된 타일입니다.';
    tile.revealed = true;
    events.push({ type: 'penaltyReveal', seat, uid: tile.uid, color: tile.color, value: tile.value });
    checkElimination(state, seat, events);
    if (!checkWin(state, events)) nextTurn(state, events);
    return null;
  }
};

/**
 * 행동 하나를 적용한다. 상태를 직접 변경한다.
 * @param {object} state createGame()이 만든 상태
 * @param {number} seat 행동하는 좌석
 * @param {{type:string}} action
 * @returns {{ok:boolean, error?:string, events:object[]}}
 */
export function applyAction(state, seat, action) {
  if (!action || typeof action.type !== 'string') return fail('잘못된 요청입니다.');
  if (!Number.isInteger(seat) || seat < 0 || seat >= state.players.length) return fail('좌석이 올바르지 않습니다.');
  if (state.phase === PHASE.GAMEOVER) return fail('게임이 끝났습니다.');
  if (state.players[seat].eliminated) return fail('탈락한 플레이어입니다.');
  const handler = Object.hasOwn(HANDLERS, action.type) ? HANDLERS[action.type] : null;
  if (!handler) return fail('알 수 없는 행동입니다.');
  const events = [];
  const error = handler(state, seat, action, events);
  if (error) return fail(error);
  return { ok: true, events };
}

/** 지금 행동해야 하는(행동할 수 있는) 좌석 목록. AI 구동과 UI 안내에 쓴다. */
export function awaitedSeats(state) {
  const all = state.players.map((_, i) => i);
  switch (state.phase) {
    case PHASE.SETUP:
      return all.filter((i) => state.players[i].setup.stage !== 'ready');
    case PHASE.DICE:
      return state.dice.tie ? all : all.filter((i) => state.dice.rolls[i] === null);
    case PHASE.DIRECTION:
      return [state.dice.winner];
    case PHASE.GAMEOVER:
      return [];
    default:
      return [state.turnIndex];
  }
}

/**
 * 특정 좌석이 볼 수 있는 게임 시야를 만든다 (JSON 직렬화 가능).
 * 남의 숨겨진 타일의 숫자와 아직 공개되지 않은 남의 뽑은 타일 숫자는 포함하지 않는다.
 * @param {object} state
 * @param {number|null} seat 관전자는 null
 */
export function makeView(state, seat) {
  const mine = (i) => seat !== null && i === seat;
  const me = seat !== null ? state.players[seat] : null;
  const pt = state.pendingTile;
  return {
    gameId: state.gameId,
    config: { ...state.config },
    phase: state.phase,
    mySeat: seat,
    turnIndex: state.turnIndex,
    turnDirection: state.turnDirection,
    turnCombo: state.turnCombo,
    winner: state.winner,
    deckCounts: { black: state.decks.black.length, white: state.decks.white.length },
    players: state.players.map((p, i) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar ?? null,
      isAI: p.isAI,
      away: p.away,
      eliminated: p.eliminated,
      setupStage: p.setup.stage,
      hand: p.hand.map((t) => ({
        uid: t.uid,
        color: t.color,
        revealed: t.revealed,
        value: t.revealed || mine(i) ? t.value : null
      }))
    })),
    mySetup: me
      ? { stage: me.setup.stage, pendingJokers: me.setup.pendingJokers.map((t) => ({ uid: t.uid, color: t.color })) }
      : null,
    pendingTile: pt
      ? {
          uid: pt.uid,
          color: pt.color,
          revealed: pt.revealed,
          value: pt.revealed || state.turnIndex === seat ? pt.value : null
        }
      : null,
    dice: state.dice
      ? { rolls: [...state.dice.rolls], tie: state.dice.tie, round: state.dice.round, winner: state.dice.winner }
      : null
  };
}
