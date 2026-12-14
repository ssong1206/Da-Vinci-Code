import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { RoomCore } from '../../../src/shared/roomCore.js';
import { CHARACTERS } from '../../../src/shared/characters.js';

const original = CHARACTERS.map((c) => c.ready);
afterEach(() => CHARACTERS.forEach((c, i) => (c.ready = original[i])));
const setReady = (ids) => CHARACTERS.forEach((c) => (c.ready = ids.includes(c.id)));

/** 타이머는 쓰지 않는 방 (게임 진행은 이 테스트의 관심사가 아니다) */
function makeRoom(opts = {}) {
  const lobbies = [];
  const out = { lobby: (i) => lobbies.push(i), state: () => {}, announce: () => {}, error: () => {}, changed: () => {} };
  const timers = { set: () => 0, clear: () => {} };
  const room = new RoomCore({ code: 'ABC234', name: '1모둠', maxPlayers: 3, includeJoker: false, fillBots: false, out, timers, ...opts });
  return { room, lobbies };
}

describe('RoomCore 동물 캐릭터', () => {
  test('고르면 대기실 정보에 반영되어 모두에게 보인다', () => {
    const { room, lobbies } = makeRoom();
    room.join('u1', 'a');
    room.join('u2', 'b');
    assert.equal(room.setAvatar('u2', 'bulldog'), null);
    assert.deepEqual(lobbies.at(-1).members.map((m) => m.avatar), [null, 'bulldog']);
  });

  test('모르는 캐릭터·모르는 사람·시작 뒤에는 거부한다', () => {
    const { room } = makeRoom();
    room.join('u1', 'a');
    assert.match(room.setAvatar('u1', 'dragon'), /캐릭터/);
    assert.match(room.setAvatar('ghost', 'bulldog'), /없는/);
    room.start('u1');
    assert.match(room.setAvatar('u1', 'bulldog'), /시작/);
  });

  test('시작하면 고른 캐릭터와 봇 캐릭터가 좌석별로 정해진다', () => {
    setReady(['bulldog', 'sloth', 'goat']);
    const { room } = makeRoom({ fillBots: true }); // 정원 3명 중 사람 2명 + 봇 1명
    room.join('u1', 'a');
    room.join('u2', 'b');
    room.setAvatar('u2', 'goat');
    room.start('u1');
    const avatars = room.game.players.map((p) => p.avatar);
    assert.equal(avatars[1], 'goat'); // 사람이 고른 것
    assert.equal(avatars[0], 'bulldog'); // 안 고른 사람은 빈 캐릭터
    assert.equal(avatars[2], 'sloth'); // 봇
    assert.equal(avatars.every(Boolean), true);
  });

  test('아무도 안 골라도 모든 좌석에 준비된 캐릭터가 배정된다', () => {
    setReady(['bulldog', 'sloth']);
    const { room } = makeRoom();
    room.join('u1', 'a');
    room.start('u1');
    assert.deepEqual(room.game.players.map((p) => p.avatar), ['bulldog', 'sloth']);
  });
});
