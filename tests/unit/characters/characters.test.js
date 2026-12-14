import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { CHARACTERS, cleanAvatar, assignAvatars, readyAvatars, getCharacter, POSES } from '../../../src/shared/characters.js';
import { createGame, makeView } from '../../../src/shared/engine.js';

/** 그림이 준비된 캐릭터 수를 테스트마다 정해 두고, 끝나면 원래대로 돌린다 */
const original = CHARACTERS.map((c) => c.ready);
function setReady(ids) {
  CHARACTERS.forEach((c) => {
    c.ready = ids.includes(c.id);
  });
}
afterEach(() => CHARACTERS.forEach((c, i) => (c.ready = original[i])));

describe('캐릭터 목록', () => {
  test('id는 겹치지 않고 포즈 파일 이름 목록은 8개', () => {
    assert.equal(new Set(CHARACTERS.map((c) => c.id)).size, CHARACTERS.length);
    assert.deepEqual(POSES, ['idle', 'thinking', 'cheer', 'shocked', 'defeated', 'reach', 'grip', 'point']);
  });

  test('cleanAvatar는 알려진 id만 통과시킨다 (네트워크 입력을 믿지 않는다)', () => {
    assert.equal(cleanAvatar('bulldog'), 'bulldog');
    for (const bad of ['', 'dragon', null, undefined, 7, {}, ['bulldog'], '../../etc', '__proto__', 'constructor']) {
      assert.equal(cleanAvatar(bad), null, String(bad));
    }
    assert.equal(getCharacter('constructor'), null);
  });
});

describe('assignAvatars', () => {
  test('준비된 캐릭터가 하나도 없으면 전부 null', () => {
    setReady([]);
    assert.deepEqual(assignAvatars(['bulldog', null, null]), [null, null, null]);
  });

  test('사람이 고른 캐릭터는 그대로 두고, 봇은 안 쓰인 캐릭터를 목록 순서대로 받는다', () => {
    setReady(['bulldog', 'sloth', 'goat']);
    assert.deepEqual(assignAvatars(['goat', null, null, null]), ['goat', 'bulldog', 'sloth', 'bulldog']);
  });

  test('준비되지 않은 캐릭터를 골랐으면 빈 자리로 취급한다', () => {
    setReady(['bulldog', 'sloth']);
    assert.deepEqual(assignAvatars(['monkey', null]), ['bulldog', 'sloth']);
  });

  test('항상 같은 입력에 같은 결과 (무작위가 아니다)', () => {
    setReady(['bulldog', 'sloth', 'goat']);
    const a = assignAvatars([null, null, null, null]);
    assert.deepEqual(a, assignAvatars([null, null, null, null]));
  });

  test('캐릭터가 모자라면 돌려 쓰되, 가능한 한 겹치지 않게 한다', () => {
    setReady(['bulldog']);
    assert.deepEqual(assignAvatars([null, null, null]), ['bulldog', 'bulldog', 'bulldog']);
    setReady(['bulldog', 'sloth']);
    const r = assignAvatars([null, null, null]);
    assert.equal(new Set(r.slice(0, 2)).size, 2);
  });

  test('현재 준비된 캐릭터는 최소 1마리 (불독)', () => {
    assert.ok(readyAvatars().includes('bulldog'));
  });
});

describe('엔진: 캐릭터는 화면 연출용 값으로만 실린다', () => {
  test('시야에 좌석별 avatar가 들어가고, 안 주면 null', () => {
    const game = createGame({ players: [{ name: 'a', avatar: 'bulldog' }, { name: 'b' }], seed: 7 });
    const view = makeView(game, 0);
    assert.deepEqual(view.players.map((p) => p.avatar), ['bulldog', null]);
  });

  test('캐릭터가 달라도 같은 시드면 타일 배분과 덱 순서는 같다 (규칙에 영향 없음)', () => {
    const a = createGame({ players: [{ name: 'a', avatar: 'bulldog' }, { name: 'b' }], seed: 11 });
    const b = createGame({ players: [{ name: 'a' }, { name: 'b', avatar: 'goat' }], seed: 11 });
    assert.deepEqual(a.decks.black.map((t) => t.value), b.decks.black.map((t) => t.value));
  });
});
