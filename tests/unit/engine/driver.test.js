import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PHASE, JOKER, createGame, applyAction, makeView } from '../../../src/shared/engine.js';
import { GameDriver } from '../../../src/shared/driver.js';

/** 시간을 직접 흘려보내는 가짜 타이머 */
function fakeTimers() {
  const queue = [];
  return {
    queue,
    set(fn) {
      queue.push(fn);
      return queue.length;
    },
    clear() {
      queue.length = 0;
    },
    /** 예약된 콜백을 하나 실행. 실행했으면 true */
    tick() {
      const fn = queue.shift();
      if (!fn) return false;
      fn();
      return true;
    }
  };
}

const bots = (n) => Array.from({ length: n }, (_, i) => ({ name: `B${i}`, isAI: true }));

function runToEnd(state, timers, driver, cap = 20000) {
  driver.pump();
  let steps = 0;
  while (timers.tick() && steps++ < cap);
  return steps;
}

describe('GameDriver — 일시정지/재개', () => {
  it('일시정지 중에는 봇이 행동하지 않는다', () => {
    const state = createGame({ players: bots(2), mode: 'single', seed: 1 });
    const timers = fakeTimers();
    let applied = 0;
    const driver = new GameDriver({ getState: () => state, onApplied: () => applied++, delay: () => 0, timers });
    driver.setPaused(true);
    driver.pump();
    assert.equal(timers.queue.length, 0, '일시정지 중에는 예약하지 않는다');
    assert.equal(applied, 0);
  });

  it('[회귀] 봇 타이머가 예약된 채 일시정지되어도, 재개하면 게임이 다시 진행된다', () => {
    const state = createGame({ players: bots(2), mode: 'single', seed: 1 });
    const timers = fakeTimers();
    let applied = 0;
    const driver = new GameDriver({ getState: () => state, onApplied: () => applied++, delay: () => 0, timers });

    driver.pump(); // 타이머 예약됨
    assert.equal(timers.queue.length, 1);
    driver.setPaused(true);
    timers.tick(); // 예약된 콜백이 실행되지만 일시정지라서 행동하지 않는다
    assert.equal(applied, 0);
    assert.equal(timers.queue.length, 0, '이 시점에는 대기 중인 타이머가 없다 (원본은 여기서 영영 멈췄다)');

    driver.setPaused(false); // 재개
    assert.equal(timers.queue.length, 1, '재개하면 다시 예약된다');
    timers.tick();
    assert.equal(applied, 1);
  });

  it('자리를 비운(away) 사람도 봇이 대신 둔다', () => {
    const state = createGame({ players: [{ name: 'H' }, { name: 'B', isAI: true }], mode: 'single', seed: 2 });
    const timers = fakeTimers();
    const driver = new GameDriver({ getState: () => state, onApplied: () => {}, delay: () => 0, timers });
    driver.pump();
    assert.equal(timers.queue.length, 1, '봇 좌석(1번)이 설정 중이므로 예약');
    timers.clear();
    driver.timer = null;
    state.players[0].away = true;
    // 0번(사람, away)과 1번(봇) 모두 봇처럼 진행되어 끝까지 간다
    const steps = runToEnd(state, timers, driver);
    assert.ok(steps > 0);
    assert.equal(state.phase, PHASE.GAMEOVER);
  });
});

describe('봇끼리 끝까지 시뮬레이션', () => {
  for (const mode of ['single', 'multi']) {
    for (const includeJoker of [true, false]) {
      for (const n of [2, 3, 4]) {
        it(`${n}인 · ${mode} · 조커 ${includeJoker ? '포함' : '제외'} — 20개 시드가 모두 정상 종료`, () => {
          for (let seed = 1; seed <= 20; seed++) {
            const state = createGame({ players: bots(n), includeJoker, mode, seed });
            const timers = fakeTimers();
            const driver = new GameDriver({ getState: () => state, onApplied: () => {}, delay: () => 0, timers });
            runToEnd(state, timers, driver);

            assert.equal(driver.lastError, null, `seed ${seed}: ${driver.lastError}`);
            assert.equal(state.phase, PHASE.GAMEOVER, `seed ${seed}: 끝나지 않음`);

            // 불변식: 타일 보존, 승자 1명, 나머지 전원 탈락, 승자 패 전부 공개
            const total = (includeJoker ? 13 : 12) * 2;
            const inHands = state.players.reduce((sum, p) => sum + p.hand.length, 0);
            assert.equal(inHands + state.decks.black.length + state.decks.white.length, total, `seed ${seed}: 타일 수 불일치`);
            assert.equal(state.pendingTile, null);
            state.players.forEach((p, i) => {
              if (i === state.winner) assert.ok(p.hand.every((t) => t.revealed));
              else assert.equal(p.eliminated, true, `seed ${seed}: ${i}번이 탈락하지 않음`);
            });
            // 정렬 불변식: 일반 타일은 항상 오름차순
            state.players.forEach((p) => {
              const normals = p.hand.filter((t) => t.value !== JOKER);
              for (let i = 1; i < normals.length; i++) {
                assert.ok(
                  normals[i - 1].value < normals[i].value ||
                    (normals[i - 1].value === normals[i].value && normals[i - 1].color === 'black'),
                  `seed ${seed}: 정렬 깨짐`
                );
              }
            });
          }
        });
      }
    }
  }

  it('같은 시드면 같은 승자 (결정성)', () => {
    const play = (seed) => {
      const state = createGame({ players: bots(3), mode: 'multi', seed });
      const timers = fakeTimers();
      const driver = new GameDriver({ getState: () => state, onApplied: () => {}, delay: () => 0, timers });
      runToEnd(state, timers, driver);
      return `${state.winner}:${state.players.map((p) => p.hand.length).join(',')}`;
    };
    assert.equal(play(99), play(99));
  });

  it('봇은 상대의 숨겨진 숫자를 훔쳐보지 않는다 — 시야에 없는 값은 null', () => {
    const state = createGame({ players: bots(2), mode: 'single', seed: 5 });
    const timers = fakeTimers();
    const driver = new GameDriver({
      getState: () => state,
      onApplied: () => {
        const v = makeView(state, 0);
        assert.ok(v.players[1].hand.every((t) => t.revealed || t.value === null));
      },
      delay: () => 0,
      timers
    });
    runToEnd(state, timers, driver);
  });

  it('applyAction은 끝난 게임을 거부한다', () => {
    const state = createGame({ players: bots(2), mode: 'single', seed: 8 });
    const timers = fakeTimers();
    const driver = new GameDriver({ getState: () => state, onApplied: () => {}, delay: () => 0, timers });
    runToEnd(state, timers, driver);
    assert.equal(applyAction(state, 0, { type: 'draw', color: 'black' }).ok, false);
  });
});
