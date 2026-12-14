import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, makeView } from '../../../src/shared/engine.js';
import { encodeState, decodeState } from '../../../src/client/net/firebase/codec.js';

/** Firebase Realtime Database의 저장 방식 흉내: null 값과 빈 배열은 사라진다 */
function firebaseStore(value) {
  if (Array.isArray(value)) {
    const items = value.map(firebaseStore);
    return items.every((x) => x === undefined) ? undefined : items;
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const stored = firebaseStore(v);
      if (stored !== undefined) out[k] = stored;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return value === null ? undefined : value;
}

const makeFreshView = () => {
  const game = createGame({ players: [{ name: 'a' }, { name: 'b' }], includeJoker: true, mode: 'multi', seed: 7 });
  return makeView(game, 0);
};

test('날것으로 저장하면 숨은 타일의 value:null이 사라진다 (문제의 재현)', () => {
  const view = makeFreshView();
  const stored = firebaseStore({ view });
  const opponent = stored.view.players[1];
  // 아직 아무도 패를 받기 전이라 hand가 비어 있어 필드째 사라진다
  assert.equal(opponent.hand, undefined);
});

test('인코딩해서 저장하면 빈 손패와 null 값이 그대로 돌아온다', () => {
  const view = makeFreshView();
  const roundTrip = decodeState(firebaseStore({ data: encodeState({ view }) }).data);
  assert.deepEqual(roundTrip.view.players[1].hand, []);
  assert.deepEqual(roundTrip, { view });
});

test('숨은 타일의 value는 null로 돌아온다 (undefined가 아니다)', () => {
  const game = createGame({ players: [{ name: 'a' }, { name: 'b' }], includeJoker: false, mode: 'multi', seed: 3 });
  const view = makeView(game, 0);
  // 가짜 손패를 하나 넣어 숨은 값 처리를 확인한다
  view.players[1].hand = [{ uid: 't1', color: 'black', revealed: false, value: null }];
  const back = decodeState(firebaseStore({ data: encodeState({ view }) }).data);
  assert.equal(back.view.players[1].hand[0].value, null);
});

test('깨진 문자열이나 객체가 아닌 값은 null로 처리한다', () => {
  assert.equal(decodeState('{깨진'), null);
  assert.equal(decodeState('123'), null);
  assert.equal(decodeState(undefined), null);
});
