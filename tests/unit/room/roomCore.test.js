import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { RoomCore } from '../../../src/shared/roomCore.js';
import { decide } from '../../../src/shared/ai.js';
import { PHASE } from '../../../src/shared/engine.js';

/** 시간을 직접 돌리는 가짜 타이머 */
function fakeTimers() {
  const queue = [];
  let id = 0;
  return {
    set: (fn) => {
      queue.push({ id: ++id, fn });
      return id;
    },
    clear: (tid) => {
      const i = queue.findIndex((t) => t.id === tid);
      if (i >= 0) queue.splice(i, 1);
    },
    runNext: () => {
      const t = queue.shift();
      if (t) t.fn();
      return Boolean(t);
    },
    get pending() {
      return queue.length;
    }
  };
}

function makeRoom(opts = {}) {
  const log = { lobby: [], state: new Map(), announce: [], changed: 0 };
  const timers = fakeTimers();
  const out = {
    lobby: (info) => log.lobby.push(info),
    state: (id, payload) => {
      const arr = log.state.get(id) || [];
      arr.push(payload);
      log.state.set(id, arr);
    },
    announce: (a) => log.announce.push(a),
    error: () => {},
    changed: () => {
      log.changed += 1;
    }
  };
  const room = new RoomCore({ code: 'ABC234', name: '1모둠', maxPlayers: 3, includeJoker: true, fillBots: false, out, timers, ...opts });
  return { room, log, timers };
}

const last = (log, id) => log.state.get(id).at(-1);

describe('RoomCore 입장/퇴장', () => {
  test('입장하면 대기실 정보가 나가고 첫 입장자가 방장', () => {
    const { room, log } = makeRoom();
    assert.equal(room.join('u1', '민수').ok, true);
    room.join('u2', '지아');
    const info = log.lobby.at(-1);
    assert.deepEqual(info.members.map((m) => [m.name, m.host]), [['민수', true], ['지아', false]]);
    assert.equal(info.started, false);
  });

  test('이름이 겹치면 번호가 붙고, 이름은 길이 제한과 제어문자 제거', () => {
    const { room } = makeRoom();
    room.join('u1', '민수');
    room.join('u2', '민수');
    room.join('u3', 'a\u0000b'.padEnd(40, 'x'));
    assert.equal(room.members[1].name, '민수2');
    assert.equal(room.members[2].name.length, 10);
    assert.ok(!/[\u0000-\u001f]/.test(room.members[2].name));
  });

  test('정원이 차면 거부하고, 대기실에서 나가면 자리가 빈다', () => {
    const { room } = makeRoom({ maxPlayers: 2 });
    room.join('u1', 'a');
    room.join('u2', 'b');
    assert.equal(room.join('u3', 'c').ok, false);
    room.leave('u2');
    assert.equal(room.join('u3', 'c').ok, true);
  });
});

describe('RoomCore 게임 진행', () => {
  test('방장이 아니면 시작할 수 없다', () => {
    const { room } = makeRoom();
    room.join('u1', 'a');
    room.join('u2', 'b');
    assert.match(room.start('u2'), /방장/);
    assert.equal(room.start('u1'), null);
    assert.match(room.start('u1'), /이미/);
  });

  test('혼자 시작하면 봇 1명이 함께한다', () => {
    const { room } = makeRoom();
    room.join('u1', 'a');
    room.start('u1');
    assert.deepEqual(room.game.players.map((p) => p.isAI), [false, true]);
  });

  test('각자에게는 자기 시야만 가고 상대의 숨은 패 값은 null', () => {
    const { room, log } = makeRoom();
    room.join('u1', 'a');
    room.join('u2', 'b');
    room.start('u1');
    for (const id of ['u1', 'u2']) {
      const { view } = last(log, id);
      view.players.forEach((p, seat) => {
        if (seat === view.mySeat) return;
        assert.ok(p.hand.every((t) => t.revealed || t.value === null));
      });
    }
    assert.notEqual(last(log, 'u1').view.mySeat, last(log, 'u2').view.mySeat);
  });

  test('게임이 시작된 뒤 새로 들어오려는 사람은 거부, 원래 참가자는 재접속', () => {
    const { room } = makeRoom();
    room.join('u1', 'a');
    room.join('u2', 'b');
    room.start('u1');
    assert.equal(room.join('u9', 'zzz').ok, false);
    room.setOnline('u2', false);
    assert.equal(room.game.players[room.members[1].seat].away, true);
    const r = room.join('u2', 'b');
    assert.equal(r.reconnect, true);
    assert.equal(room.game.players[room.members[1].seat].away, false);
  });

  test('일시정지 중에는 행동이 거부되고 재개하면 다시 받는다', () => {
    const { room } = makeRoom();
    room.join('u1', 'a');
    room.join('u2', 'b');
    room.start('u1');
    room.setPaused(true);
    assert.match(room.act('u1', { type: 'chooseInitial', blackCount: 2 }), /일시정지/);
    room.setPaused(false);
    assert.equal(room.act('u1', { type: 'chooseInitial', blackCount: 2 }), null);
  });

  test('모르는 사람의 행동은 거부', () => {
    const { room } = makeRoom();
    room.join('u1', 'a');
    room.start('u1');
    assert.ok(room.act('nobody', { type: 'rollDice' }));
  });

  test('공지는 out.announce로 나가고 재접속자에게 다시 전달된다', () => {
    const { room, log } = makeRoom();
    room.join('u1', 'a');
    room.announce('조용히!');
    assert.equal(log.announce.at(-1).text, '조용히!');
    room.sendInitial('u1');
    assert.equal(log.announce.length, 2);
  });

  test('두 사람이 끝까지 두면 승자가 나오고, 다시 하기는 전원 투표가 필요', () => {
    const { room, log, timers } = makeRoom();
    room.join('u1', 'a');
    room.join('u2', 'b');
    room.start('u1');

    let guard = 0;
    while (room.game.phase !== PHASE.GAMEOVER && guard++ < 5000) {
      for (const m of room.members) {
        const action = decide(room.game, m.seat);
        if (action) room.act(m.id, action);
      }
      while (timers.pending) timers.runNext();
    }
    assert.equal(room.game.phase, PHASE.GAMEOVER);
    assert.equal(last(log, 'u1').view.phase, 'GAMEOVER');

    const gameId = last(log, 'u1').view.gameId;
    room.rematch('u1');
    assert.deepEqual(last(log, 'u1').rematch, { votes: 1, needed: 2 });
    assert.equal(last(log, 'u1').view.gameId, gameId);
    room.rematch('u2');
    assert.notEqual(last(log, 'u1').view.gameId, gameId);
    assert.equal(last(log, 'u1').view.phase, 'SETUP');
  });
});
