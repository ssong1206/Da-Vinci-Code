/** 모둠 방 대기실: 입장한 친구 목록과 [게임 시작] */
import { $, el, show, hide } from '../dom.js';
import { session } from '../session.js';
import { mountPicker, avatarSrc } from './characterPicker.js';
import { CHARACTERS_ENABLED, getCharacter } from '../../shared/characters.js';

let current = null; // 대기실이 속한 OnlineController

export function renderWaitingRoom(controller, room, isHost) {
  current = controller;
  $('waiting-room-name').textContent = room.name;
  $('waiting-room-code').textContent = `CODE ${room.code}`;
  $('waiting-room-info').textContent =
    `최대 ${room.maxPlayers}명 · 조커 ${room.includeJoker ? '포함' : '제외'} · 현재 ${room.members.length}명`;

  const list = $('waiting-members');
  list.replaceChildren();
  room.members.forEach((m) => {
    const row = el('li', 'flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-800/80 border border-slate-700/60');
    const who = el('span', 'flex items-center gap-2 min-w-0');
    const portrait = el('span', 'member-avatar shrink-0 block w-9 h-9 rounded-lg overflow-hidden bg-slate-950/60 border border-slate-700');
    if (CHARACTERS_ENABLED && getCharacter(m.avatar)?.ready) {
      const img = el('img', 'w-full h-full object-cover object-top');
      img.src = avatarSrc(m.avatar);
      img.alt = getCharacter(m.avatar).name;
      img.draggable = false;
      portrait.appendChild(img);
    }
    if (CHARACTERS_ENABLED) who.appendChild(portrait);
    who.appendChild(el('span', 'text-sm font-bold text-white truncate', m.name));
    row.appendChild(who);
    const tags = el('span', 'flex items-center gap-1.5 shrink-0');
    if (m.name === controller.name) tags.appendChild(el('span', 'text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-500/25 text-indigo-200 border border-indigo-400/40', '나'));
    if (m.host) tags.appendChild(el('span', 'text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-500/25 text-amber-200 border border-amber-400/40', '방장'));
    row.appendChild(tags);
    list.appendChild(row);
  });

  const start = $('btn-waiting-start');
  start.classList.toggle('hidden', !isHost);
  setWaitingHint(
    !isHost
      ? '방장이 게임을 시작하기를 기다리는 중입니다...'
      : room.fillBots
        ? '[게임 시작]을 누르면 빈 자리는 AI 봇이 채웁니다.'
        : room.members.length < 2
          ? '혼자 시작하면 AI 봇 1명이 함께합니다. 친구가 올 때까지 기다려도 됩니다.'
          : '모두 들어왔으면 [게임 시작]을 누르세요.'
  );
  show('modal-waiting');
}

export function setWaitingHint(text) {
  $('waiting-hint').textContent = text;
}

export function closeWaitingRoom() {
  current = null;
  hide('modal-waiting');
}

export function bindWaitingRoom(onLeave) {
  // 대기실에서 동물을 바꾸면 방에도 알린다
  mountPicker($('picker-waiting'), { onChange: (id) => current?.setAvatar(id) });
  $('btn-waiting-start').addEventListener('click', () => current?.start());
  $('btn-waiting-leave').addEventListener('click', () => {
    current?.leave();
    session.controller = null;
    closeWaitingRoom();
    onLeave();
  });
}
