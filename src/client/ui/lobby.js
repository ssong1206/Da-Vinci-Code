/** 로비: 싱글(AI 대전) 시작, 모둠 방 입장 */
import { $, show, hide } from '../dom.js';
import { session } from '../session.js';
import { LocalController } from '../net/localController.js';
import { OnlineController } from '../net/onlineController.js';
import { FirebaseController } from '../net/firebase/firebaseController.js';
import { detectBackend } from '../net/backend.js';
import { enterGame, leaveGame, handleUpdate, setConnection } from '../game/presenter.js';
import { showToast } from './hud.js';
import { showAnnouncement } from './flowUi.js';
import { renderWaitingRoom, setWaitingHint, closeWaitingRoom, bindWaitingRoom } from './waitingRoom.js';
import { mountPicker, getAvatar } from './characterPicker.js';

let singlePlayerCount = 4;

function showJoinError(text) {
  const el = $('student-join-error');
  el.textContent = text;
  el.classList.remove('hidden');
  $('student-room-code').classList.add('border-rose-500');
  setTimeout(() => $('student-room-code').classList.remove('border-rose-500'), 1500);
}

function clearJoinError() {
  hide('student-join-error');
}

function startSingle() {
  const controller = new LocalController({
    playerName: $('single-nickname').value.trim() || '플레이어',
    playerCount: singlePlayerCount,
    includeJoker: $('single-joker-toggle').checked,
    avatar: getAvatar(),
    handlers: { onUpdate: handleUpdate, onRejected: showToast }
  });
  enterGame(controller, '싱글 AI 대전');
  controller.start();
}

/** 모둠 방에 들어간다. 새로고침 후 자동 복귀에도 같은 함수를 쓴다. */
export async function joinRoom(code, name) {
  clearJoinError();
  if (!/^[A-Z0-9]{4,8}$/.test(code)) {
    showJoinError('방 코드를 확인해 주세요. (영문/숫자 6자리)');
    return;
  }

  const Controller = (await detectBackend()) === 'firebase' ? FirebaseController : OnlineController;
  const controller = new Controller({
    code,
    name,
    handlers: {
      onLobby: ({ room, host }) => {
        sessionStorage.setItem('dvc.active', JSON.stringify({ code, name: controller.name }));
        if (!controller.avatarSent) {
          // 입장하자마자 내가 고른 동물을 방에 알린다
          controller.avatarSent = true;
          const avatar = getAvatar();
          if (avatar) controller.setAvatar(avatar);
        }
        renderWaitingRoom(controller, room, host);
      },
      onUpdate: (payload) => {
        if (session.screen !== 'game') {
          closeWaitingRoom();
          sessionStorage.setItem('dvc.active', JSON.stringify({ code, name: controller.name }));
          enterGame(controller, `모둠 방 (${code})`);
        }
        handleUpdate(payload);
      },
      onJoinFailed: (error) => {
        sessionStorage.removeItem('dvc.active');
        closeWaitingRoom();
        if (session.screen === 'game') leaveGame();
        session.controller = null;
        showJoinError(error);
      },
      onClosed: (reason) => {
        closeWaitingRoom();
        leaveGame();
        showJoinError(reason || '방이 닫혔습니다.');
      },
      onAnnounce: ({ text }) => showAnnouncement(text),
      onRejected: (error) => (session.screen === 'game' ? showToast(error) : setWaitingHint(error)),
      onConnection: setConnection
    }
  });
  session.controller = controller;
  controller.connect();
}

/** 새로고침했을 때 직전 방으로 자동 복귀 */
export function resumeActiveRoom() {
  try {
    const active = JSON.parse(sessionStorage.getItem('dvc.active') || 'null');
    if (active && typeof active.code === 'string') joinRoom(active.code, String(active.name || '학생'));
  } catch {
    sessionStorage.removeItem('dvc.active');
  }
}

export function bindLobby() {
  document.querySelectorAll('#single-player-count-group .count-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      singlePlayerCount = Number(btn.dataset.count);
      document.querySelectorAll('#single-player-count-group .count-btn').forEach((b) => {
        const active = Number(b.dataset.count) === singlePlayerCount;
        b.className = active
          ? 'count-btn btn-game px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 text-white border border-indigo-400'
          : 'count-btn btn-game px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 text-slate-300 border border-slate-700';
      });
    });
  });

  mountPicker($('picker-single'));
  mountPicker($('picker-student'));

  $('btn-start-single').addEventListener('click', startSingle);

  $('btn-join-room').addEventListener('click', () => {
    const code = $('student-room-code').value.trim().toUpperCase();
    const name = $('student-nickname').value.trim() || '학생';
    joinRoom(code, name);
  });

  bindWaitingRoom(() => show('screen-lobby'));

  // QR로 들어온 경우 (?room=코드) 방 코드를 미리 채운다
  const roomParam = new URLSearchParams(location.search).get('room');
  if (roomParam) $('student-room-code').value = roomParam.toUpperCase().slice(0, 8);
}
