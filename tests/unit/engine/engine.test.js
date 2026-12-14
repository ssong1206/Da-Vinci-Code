import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PHASE,
  JOKER,
  createGame,
  applyAction,
  awaitedSeats,
  makeView,
  compareNormalTiles,
  insertNormalTileIntoHand,
  initialCount
} from '../../../src/shared/engine.js';

/* ----------------------------- 테스트 도우미 ----------------------------- */

const tile = (color, value, revealed = false, uid = `x_${color}_${value}`) => ({ uid, color, value, revealed });
const names = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}` }));
const act = (state, seat, action) => applyAction(state, seat, action);
const mustAct = (state, seat, action) => {
  const r = applyAction(state, seat, action);
  assert.ok(r.ok, `행동 실패: ${JSON.stringify(action)} → ${r.error}`);
  return r;
};

/** 모든 좌석이 흑/백 선택 → 조커 배치 → 준비 완료까지 진행 */
function finishSetup(state, blackCount = 2) {
  const total = state.config.initialCount;
  state.players.forEach((p, seat) => {
    mustAct(state, seat, { type: 'chooseInitial', blackCount: Math.min(blackCount, total) });
    while (state.players[seat].setup.stage === 'joker') mustAct(state, seat, { type: 'placeSetupJoker', slot: 0 });
    mustAct(state, seat, { type: 'setupReady' });
  });
  return state;
}

/** 값을 순서대로 돌려주는 가짜 rng.int */
const scripted = (values) => {
  let i = 0;
  return () => values[i++];
};

/** 싱글 모드로 설정을 끝내고, 두 플레이어의 패를 직접 지정한다 */
function scenario({ hands, pending = null, phase = PHASE.GUESS, turn = 0, joker = true }) {
  const s = createGame({ players: names(hands.length), includeJoker: joker, mode: 'single', seed: 7 });
  finishSetup(s);
  hands.forEach((h, i) => {
    s.players[i].hand = h;
  });
  s.pendingTile = pending;
  s.phase = phase;
  s.turnIndex = turn;
  return s;
}

/* ------------------------------ 덱과 분배 ------------------------------- */

describe('게임 생성', () => {
  it('조커 포함이면 색마다 13장, 제외하면 12장', () => {
    const a = createGame({ players: names(2), includeJoker: true, seed: 1 });
    const b = createGame({ players: names(2), includeJoker: false, seed: 1 });
    assert.equal(a.decks.black.length, 13);
    assert.equal(a.decks.white.length, 13);
    assert.equal(b.decks.black.length, 12);
    assert.equal(b.decks.black.some((t) => t.value === JOKER), false);
  });

  it('uid는 모두 고유하고 숫자를 드러내지 않는다', () => {
    const s = createGame({ players: names(4), seed: 3 });
    const all = [...s.decks.black, ...s.decks.white];
    assert.equal(new Set(all.map((t) => t.uid)).size, all.length);
    assert.ok(all.every((t) => /^t\d+$/.test(t.uid)));
  });

  it('같은 시드면 같은 덱 순서', () => {
    const order = (seed) => createGame({ players: names(2), seed }).decks.black.map((t) => t.value).join(',');
    assert.equal(order(42), order(42));
    assert.notEqual(order(42), order(43));
  });

  it('인원 수가 2~4가 아니면 거부', () => {
    assert.throws(() => createGame({ players: names(1) }));
    assert.throws(() => createGame({ players: names(5) }));
  });

  it('초기 패 장수: 2~3인 4장, 4인 3장', () => {
    assert.equal(initialCount(2), 4);
    assert.equal(initialCount(3), 4);
    assert.equal(initialCount(4), 3);
  });
});

/* -------------------- 룰 수정 1: 초기 패 흑/백을 플레이어가 선택 -------------------- */

describe('초기 패 흑/백 선택 (공식 룰)', () => {
  it('고른 만큼의 흑/백 타일을 받는다', () => {
    const s = createGame({ players: names(2), includeJoker: false, seed: 5 });
    mustAct(s, 0, { type: 'chooseInitial', blackCount: 3 });
    const hand = s.players[0].hand;
    assert.equal(hand.length, 4);
    assert.equal(hand.filter((t) => t.color === 'black').length, 3);
    assert.equal(hand.filter((t) => t.color === 'white').length, 1);
    assert.equal(s.decks.black.length, 12 - 3);
    assert.equal(s.decks.white.length, 12 - 1);
  });

  it('전부 한 색을 골라도 된다 (4인 3장 전부 흑)', () => {
    const s = createGame({ players: names(4), includeJoker: false, seed: 5 });
    s.players.forEach((_, seat) => mustAct(s, seat, { type: 'chooseInitial', blackCount: 3 }));
    assert.equal(s.decks.black.length, 0);
    assert.equal(s.decks.white.length, 12);
  });

  it('받은 일반 타일은 정렬되어 있다', () => {
    const s = createGame({ players: names(2), includeJoker: false, seed: 9 });
    mustAct(s, 0, { type: 'chooseInitial', blackCount: 2 });
    const hand = s.players[0].hand;
    for (let i = 1; i < hand.length; i++) assert.ok(compareNormalTiles(hand[i - 1], hand[i]) <= 0);
  });

  it('잘못된 선택·중복 선택은 거부', () => {
    const s = createGame({ players: names(2), seed: 5 });
    assert.equal(act(s, 0, { type: 'chooseInitial', blackCount: 5 }).ok, false);
    assert.equal(act(s, 0, { type: 'chooseInitial', blackCount: -1 }).ok, false);
    assert.equal(act(s, 0, { type: 'chooseInitial', blackCount: 1.5 }).ok, false);
    mustAct(s, 0, { type: 'chooseInitial', blackCount: 2 });
    assert.equal(act(s, 0, { type: 'chooseInitial', blackCount: 2 }).ok, false);
  });

  it('조커를 받으면 본인이 위치를 고른 뒤에야 준비할 수 있다', () => {
    const s = createGame({ players: names(2), includeJoker: true, seed: 5 });
    const joker = s.decks.black.find((t) => t.value === JOKER);
    s.decks.black = s.decks.black.filter((t) => t !== joker);
    s.decks.black.push(joker); // 맨 위로 → 첫 흑 타일로 뽑힌다
    mustAct(s, 0, { type: 'chooseInitial', blackCount: 1 });
    assert.equal(s.players[0].setup.stage, 'joker');
    assert.deepEqual(s.players[0].setup.pendingJokers, [joker]);
    assert.equal(act(s, 0, { type: 'setupReady' }).ok, false);
    assert.equal(act(s, 0, { type: 'placeSetupJoker', slot: 99 }).ok, false);
    mustAct(s, 0, { type: 'placeSetupJoker', slot: 2 });
    assert.equal(s.players[0].hand[2], joker);
    assert.equal(s.players[0].setup.stage, 'review');
    mustAct(s, 0, { type: 'setupReady' });
  });

  it('모두 준비하면 싱글은 내 턴(DRAW), 멀티는 주사위(DICE)', () => {
    const single = finishSetup(createGame({ players: names(2), mode: 'single', seed: 2 }));
    assert.equal(single.phase, PHASE.DRAW);
    assert.equal(single.turnIndex, 0);
    const multi = finishSetup(createGame({ players: names(3), mode: 'multi', seed: 2 }));
    assert.equal(multi.phase, PHASE.DICE);
  });
});

/* ------------------------------- 정렬 규칙 ------------------------------- */

describe('정렬', () => {
  it('같은 숫자면 검정이 왼쪽', () => {
    assert.ok(compareNormalTiles(tile('black', 5), tile('white', 5)) < 0);
    assert.ok(compareNormalTiles(tile('white', 5), tile('black', 5)) > 0);
    assert.ok(compareNormalTiles(tile('white', 4), tile('black', 5)) < 0);
  });

  it('조커 위치를 유지한 채 일반 타일을 끼워 넣는다', () => {
    const hand = [tile('black', 3), tile('white', JOKER, false, 'jk'), tile('black', 7)];
    insertNormalTileIntoHand(hand, tile('white', 5, false, 'n5'));
    assert.deepEqual(hand.map((t) => t.uid), ['x_black_3', 'jk', 'n5', 'x_black_7']);
  });
});

/* ------------------------------ 주사위/방향 ------------------------------- */

describe('주사위와 진행 방향 (멀티)', () => {
  const diceGame = () => finishSetup(createGame({ players: names(2), mode: 'multi', seed: 11 }));

  it('동점이면 다시 굴리고, 승자만 방향을 고른다', () => {
    const s = diceGame();
    s.rng.int = scripted([3, 3, 5, 0]); // 4,4 동점 → 6,1
    mustAct(s, 0, { type: 'rollDice' });
    assert.equal(act(s, 0, { type: 'rollDice' }).ok, false, '같은 라운드에 두 번 굴릴 수 없다');
    mustAct(s, 1, { type: 'rollDice' });
    assert.equal(s.dice.tie, true);
    assert.deepEqual(awaitedSeats(s), [0, 1]);

    mustAct(s, 0, { type: 'rollDice' }); // 새 라운드 시작
    assert.equal(s.dice.round, 2);
    assert.equal(s.dice.tie, false);
    mustAct(s, 1, { type: 'rollDice' });
    assert.equal(s.phase, PHASE.DIRECTION);
    assert.equal(s.dice.winner, 0);

    assert.equal(act(s, 1, { type: 'chooseDirection', dir: 1 }).ok, false);
    assert.equal(act(s, 0, { type: 'chooseDirection', dir: 2 }).ok, false);
    mustAct(s, 0, { type: 'chooseDirection', dir: -1 });
    assert.equal(s.turnDirection, -1);
    assert.equal(s.phase, PHASE.DRAW);
    assert.equal(s.turnIndex, 0);
  });
});

/* -------------------------------- 추리 ---------------------------------- */

describe('추리', () => {
  it('맞히면 공개되고 콤보가 오르며 계속/멈춤을 고를 수 있다', () => {
    const s = scenario({
      hands: [[tile('black', 1, false, 'a1')], [tile('white', 5, false, 'tgt'), tile('white', 9, false, 'o9')]],
      pending: tile('black', 4, false, 'pend')
    });
    const r = mustAct(s, 0, { type: 'guess', targetUid: 'tgt', value: 5 });
    assert.equal(r.events[0].correct, true);
    assert.equal(r.events[0].combo, 1);
    assert.equal(s.players[1].hand[0].revealed, true);
    assert.equal(s.phase, PHASE.DECIDE);
    mustAct(s, 0, { type: 'guess', targetUid: 'o9', value: 9 });
    assert.equal(s.turnCombo, 2);
  });

  it('틀리면 방금 뽑은 일반 타일이 공개되어 정렬 위치에 들어가고 턴이 넘어간다', () => {
    const s = scenario({
      hands: [[tile('black', 1, false, 'a1'), tile('black', 8, false, 'a8')], [tile('white', 5, false, 'tgt')]],
      pending: tile('black', 4, false, 'pend')
    });
    const r = mustAct(s, 0, { type: 'guess', targetUid: 'tgt', value: 6 });
    assert.equal(r.events[0].correct, false);
    assert.deepEqual(s.players[0].hand.map((t) => t.uid), ['a1', 'pend', 'a8']);
    assert.equal(s.players[0].hand[1].revealed, true);
    assert.equal(s.pendingTile, null);
    assert.equal(s.turnIndex, 1);
    assert.equal(s.phase, PHASE.DRAW);
  });

  it('남의 타일/공개 타일/잘못된 값/내 차례가 아닌 추리는 거부', () => {
    const s = scenario({
      hands: [[tile('black', 1, false, 'mine')], [tile('white', 5, false, 'tgt'), tile('white', 6, true, 'open')]],
      pending: tile('black', 4, false, 'pend'),
      joker: false
    });
    assert.equal(act(s, 0, { type: 'guess', targetUid: 'mine', value: 1 }).ok, false);
    assert.equal(act(s, 0, { type: 'guess', targetUid: 'open', value: 6 }).ok, false);
    assert.equal(act(s, 0, { type: 'guess', targetUid: 'tgt', value: 12 }).ok, false);
    assert.equal(act(s, 0, { type: 'guess', targetUid: 'tgt', value: JOKER }).ok, false, '조커 제외 게임');
    assert.equal(act(s, 0, { type: 'guess', targetUid: 'nope', value: 1 }).ok, false);
    assert.equal(act(s, 1, { type: 'guess', targetUid: 'mine', value: 1 }).ok, false, '내 차례 아님');
  });

  it('DRAW 단계에서는 추리할 수 없다', () => {
    const s = scenario({ hands: [[tile('black', 1)], [tile('white', 5, false, 'tgt')]], phase: PHASE.DRAW });
    assert.equal(act(s, 0, { type: 'guess', targetUid: 'tgt', value: 5 }).ok, false);
  });
});

/* ------------ 룰 수정 2: 공개된 조커의 위치는 주인이 정한다 ------------ */

describe('오답으로 공개된 조커 (공식 룰)', () => {
  const jokerScenario = () =>
    scenario({
      hands: [
        [tile('black', 1, false, 'a1'), tile('black', 8, false, 'a8')],
        [tile('white', 5, false, 'tgt'), tile('white', 9, false, 'o9')]
      ],
      pending: tile('black', JOKER, false, 'jk')
    });

  it('무작위가 아니라 주인이 위치를 고르는 단계로 넘어간다', () => {
    const s = jokerScenario();
    mustAct(s, 0, { type: 'guess', targetUid: 'tgt', value: 6 });
    assert.equal(s.phase, PHASE.PLACE_REVEALED_JOKER);
    assert.equal(s.pendingTile.uid, 'jk');
    assert.equal(s.pendingTile.revealed, true);
    assert.equal(s.turnIndex, 0, '위치를 정하기 전에는 턴이 넘어가지 않는다');
  });

  it('주인만 놓을 수 있고, 고른 위치에 정확히 들어간다', () => {
    const s = jokerScenario();
    mustAct(s, 0, { type: 'guess', targetUid: 'tgt', value: 6 });
    assert.equal(act(s, 1, { type: 'place', slot: 0 }).ok, false);
    assert.equal(act(s, 0, { type: 'place', slot: 3 }).ok, false, '범위 밖 위치');
    assert.equal(act(s, 0, { type: 'place' }).ok, false, '위치 필수');
    mustAct(s, 0, { type: 'place', slot: 1 });
    assert.deepEqual(s.players[0].hand.map((t) => t.uid), ['a1', 'jk', 'a8']);
    assert.equal(s.players[0].hand[1].revealed, true);
    assert.equal(s.pendingTile, null);
    assert.equal(s.turnIndex, 1);
    assert.equal(s.phase, PHASE.DRAW);
  });

  it('다른 플레이어에게도 공개된 조커 값이 보인다', () => {
    const s = jokerScenario();
    mustAct(s, 0, { type: 'guess', targetUid: 'tgt', value: 6 });
    assert.equal(makeView(s, 1).pendingTile.value, JOKER);
  });
});

/* ---------------------- 턴 종료와 타이밍 추론 방지 ---------------------- */

describe('턴 마치기', () => {
  const afterCorrect = (pending) => {
    const s = scenario({
      hands: [[tile('black', 1, false, 'a1')], [tile('white', 5, false, 'tgt'), tile('white', 9, false, 'o9')]],
      pending
    });
    mustAct(s, 0, { type: 'guess', targetUid: 'tgt', value: 5 });
    return s;
  };

  it('일반 타일과 조커 모두 같은 PLACE_PENDING 단계를 거친다', () => {
    const a = afterCorrect(tile('black', 4, false, 'n4'));
    const b = afterCorrect(tile('black', JOKER, false, 'jk'));
    mustAct(a, 0, { type: 'endTurn' });
    mustAct(b, 0, { type: 'endTurn' });
    assert.equal(a.phase, PHASE.PLACE_PENDING);
    assert.equal(b.phase, PHASE.PLACE_PENDING);
    assert.deepEqual(makeView(a, 1).phase, makeView(b, 1).phase);
  });

  it('일반 타일은 자동 정렬, 조커는 고른 위치에 비공개로 들어간다', () => {
    const a = afterCorrect(tile('black', 4, false, 'n4'));
    mustAct(a, 0, { type: 'endTurn' });
    mustAct(a, 0, { type: 'place', slot: 0 }); // 일반 타일은 slot 무시
    assert.deepEqual(a.players[0].hand.map((t) => t.uid), ['a1', 'n4']);
    assert.equal(a.players[0].hand[1].revealed, false);
    assert.equal(a.turnIndex, 1);

    const b = afterCorrect(tile('black', JOKER, false, 'jk'));
    mustAct(b, 0, { type: 'endTurn' });
    assert.equal(act(b, 0, { type: 'place', slot: 5 }).ok, false);
    mustAct(b, 0, { type: 'place', slot: 0 });
    assert.deepEqual(b.players[0].hand.map((t) => t.uid), ['jk', 'a1']);
    assert.equal(b.players[0].hand[0].revealed, false);
  });

  it('첫 추리 전에는 멈출 수 없다', () => {
    const s = scenario({ hands: [[tile('black', 1)], [tile('white', 5)]], pending: tile('black', 4) });
    assert.equal(act(s, 0, { type: 'endTurn' }).ok, false);
  });
});

/* ------------------------- 더미 소진 후 벌칙 공개 ------------------------- */

describe('더미 소진 후 오답', () => {
  it('뽑은 타일이 없으면 내 숨겨진 타일 1개를 직접 공개한다', () => {
    const s = scenario({
      hands: [[tile('black', 1, false, 'a1'), tile('black', 2, false, 'a2')], [tile('white', 5, false, 'tgt')]],
      pending: null
    });
    s.decks.black = [];
    s.decks.white = [];
    mustAct(s, 0, { type: 'guess', targetUid: 'tgt', value: 6 });
    assert.equal(s.phase, PHASE.PENALTY_REVEAL);
    assert.equal(act(s, 0, { type: 'penaltyReveal', uid: 'tgt' }).ok, false, '남의 타일 불가');
    mustAct(s, 0, { type: 'penaltyReveal', uid: 'a2' });
    assert.equal(s.players[0].hand[1].revealed, true);
    assert.equal(act(s, 1, { type: 'penaltyReveal', uid: 'a1' }).ok, false);
    assert.equal(s.turnIndex, 1);
  });
});

/* ------------------------------ 탈락과 승리 ------------------------------ */

describe('탈락과 승리', () => {
  it('마지막 상대 타일을 맞히면 게임이 끝나고 승자의 패가 모두 공개된다', () => {
    const s = scenario({
      hands: [[tile('black', 1, false, 'a1'), tile('black', 8, false, 'a8')], [tile('white', 5, false, 'tgt')]],
      pending: tile('black', 4, false, 'pend')
    });
    const r = mustAct(s, 0, { type: 'guess', targetUid: 'tgt', value: 5 });
    assert.equal(s.phase, PHASE.GAMEOVER);
    assert.equal(s.winner, 0);
    assert.equal(s.players[1].eliminated, true);
    assert.equal(s.pendingTile, null);
    assert.deepEqual(s.players[0].hand.map((t) => t.uid), ['a1', 'pend', 'a8']);
    assert.ok(s.players[0].hand.every((t) => t.revealed));
    const over = r.events.find((e) => e.type === 'gameover');
    assert.deepEqual(over.revealedUids.sort(), ['a1', 'a8', 'pend']);
    assert.equal(act(s, 0, { type: 'draw', color: 'black' }).ok, false, '끝난 게임은 행동 불가');
  });

  it('3인: 한 명이 탈락해도 게임은 계속되고 탈락자는 건너뛴다', () => {
    const s = scenario({
      hands: [[tile('black', 1, false, 'a1')], [tile('white', 5, false, 'tgt')], [tile('white', 2, false, 'c2')]],
      pending: tile('black', 4, false, 'pend')
    });
    mustAct(s, 0, { type: 'guess', targetUid: 'tgt', value: 5 });
    assert.equal(s.players[1].eliminated, true);
    assert.equal(s.phase, PHASE.DECIDE);
    mustAct(s, 0, { type: 'endTurn' });
    mustAct(s, 0, { type: 'place', slot: 0 });
    assert.equal(s.turnIndex, 2, '탈락한 1번을 건너뛴다');
    assert.equal(act(s, 1, { type: 'draw', color: 'black' }).ok, false, '탈락자는 행동 불가');
  });

  it('반시계 방향 진행', () => {
    const s = scenario({
      hands: [[tile('black', 1)], [tile('white', 5, false, 'tgt')], [tile('white', 2)]],
      pending: tile('black', 4, false, 'pend')
    });
    s.turnDirection = -1;
    mustAct(s, 0, { type: 'guess', targetUid: 'tgt', value: 6 });
    assert.equal(s.turnIndex, 2);
  });
});

/* -------------------------- 정보 은닉 (시야) --------------------------- */

describe('makeView — 숨겨진 정보', () => {
  const game = () =>
    scenario({
      hands: [[tile('black', 1, false, 'a1'), tile('black', 8, true, 'a8')], [tile('white', 5, false, 'b5'), tile('white', 6, true, 'b6')]],
      pending: tile('black', 4, false, 'pend')
    });

  it('상대의 숨겨진 타일 숫자는 null, 내 타일과 공개된 타일은 보인다', () => {
    const v = makeView(game(), 1);
    assert.equal(v.players[0].hand[0].value, null, '상대 숨김 타일');
    assert.equal(v.players[0].hand[1].value, 8, '공개된 타일');
    assert.equal(v.players[1].hand[0].value, 5, '내 숨김 타일');
  });

  it('턴 주인이 아니면 뽑은 타일의 숫자를 볼 수 없다 (색은 보인다)', () => {
    const s = game();
    assert.equal(makeView(s, 0).pendingTile.value, 4);
    const other = makeView(s, 1).pendingTile;
    assert.equal(other.value, null);
    assert.equal(other.color, 'black');
  });

  it('관전자(seat=null)는 숨겨진 숫자를 전혀 보지 못한다', () => {
    const v = makeView(game(), null);
    assert.equal(v.mySeat, null);
    assert.equal(v.mySetup, null);
    assert.ok(v.players.every((p) => p.hand.every((t) => t.revealed || t.value === null)));
    assert.equal(v.pendingTile.value, null);
  });

  it('JSON 직렬화가 가능하고 상태 내부(rng, decks)를 노출하지 않는다', () => {
    const v = JSON.parse(JSON.stringify(makeView(game(), 0)));
    assert.equal(v.rng, undefined);
    assert.equal(v.decks, undefined);
    assert.deepEqual(Object.keys(v.deckCounts).sort(), ['black', 'white']);
  });
});

/* ----------------------------- awaitedSeats ----------------------------- */

describe('awaitedSeats', () => {
  it('단계별로 행동할 좌석을 알려준다', () => {
    const s = createGame({ players: names(3), includeJoker: false, mode: 'multi', seed: 4 });
    assert.deepEqual(awaitedSeats(s), [0, 1, 2]);
    mustAct(s, 1, { type: 'chooseInitial', blackCount: 2 });
    mustAct(s, 1, { type: 'setupReady' });
    assert.deepEqual(awaitedSeats(s), [0, 2]);
    s.phase = PHASE.GUESS;
    s.turnIndex = 2;
    assert.deepEqual(awaitedSeats(s), [2]);
    s.phase = PHASE.GAMEOVER;
    assert.deepEqual(awaitedSeats(s), []);
  });
});

/* ------------------------------ 잘못된 입력 ------------------------------ */

describe('입력 검증', () => {
  it('알 수 없는 행동·이상한 좌석은 거부 (프로토타입 키 포함)', () => {
    const s = createGame({ players: names(2), seed: 1 });
    assert.equal(act(s, 0, null).ok, false);
    assert.equal(act(s, 0, { type: 'hack' }).ok, false);
    assert.equal(act(s, 0, { type: 'constructor' }).ok, false);
    assert.equal(act(s, 0, { type: '__proto__' }).ok, false);
    assert.equal(act(s, 5, { type: 'setupReady' }).ok, false);
    assert.equal(act(s, -1, { type: 'setupReady' }).ok, false);
    assert.equal(act(s, 0.5, { type: 'setupReady' }).ok, false);
  });
});
