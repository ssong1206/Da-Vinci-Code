/**
 * 교사 대시보드. 서버에 PIN으로 인증한 뒤 방 생성/삭제, 일시정지, 공지, QR 공유를 한다.
 * 방 이름·참가자 이름은 학생이 정할 수 있는 값이므로 HTML에 넣기 전에 반드시 이스케이프한다.
 */
import { $, show, hide, escapeHtml } from '../dom.js';
import { switchScreen } from '../screens.js';
import { wsUrl } from '../net/onlineController.js';

let ws = null;
let authed = false;
let rooms = [];
let announceTarget = 'ALL';

const send = (msg) => ws && ws.readyState === 1 && ws.send(JSON.stringify(msg));

function setBadge(text, tone) {
  const badge = $('teacher-conn-badge');
  badge.textContent = text;
  const tones = {
    ok: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30',
    warn: 'bg-amber-500/20 text-amber-300 border-amber-400/30',
    bad: 'bg-rose-500/20 text-rose-300 border-rose-400/30'
  };
  badge.className = `text-xs font-semibold px-2.5 py-0.5 rounded-full border ${tones[tone]}`;
}

function showAuthError(text) {
  const err = $('teacher-auth-error');
  err.textContent = text;
  err.classList.remove('hidden');
}

function connect() {
  if (ws && ws.readyState <= 1) return;
  setBadge('연결 중', 'warn');
  ws = new WebSocket(wsUrl());
  ws.addEventListener('open', () => setBadge('PIN 인증 필요', 'warn'));
  ws.addEventListener('message', (e) => {
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    if (msg.t === 'teacher_ok') {
      authed = true;
      hide('teacher-auth');
      $('teacher-pin').value = '';
      setBadge('서버 연결됨', 'ok');
    } else if (msg.t === 'teacher_denied') {
      showAuthError(msg.error);
    } else if (msg.t === 'rooms') {
      rooms = msg.rooms;
      renderRooms();
    } else if (msg.t === 'error') {
      showAuthError(msg.error);
    }
  });
  ws.addEventListener('close', () => {
    authed = false;
    setBadge('연결 끊김', 'bad');
    if ($('screen-teacher') && !$('screen-teacher').classList.contains('hidden')) show('teacher-auth');
  });
}

function closeTeacher() {
  ws?.close();
  ws = null;
  authed = false;
  rooms = [];
  switchScreen('lobby');
}

function renderRooms() {
  const grid = $('teacher-rooms-grid');
  $('teacher-room-count').textContent = String(rooms.length);
  if (rooms.length === 0) {
    grid.innerHTML =
      '<div class="col-span-full glass-light rounded-2xl p-8 text-center text-slate-400 text-sm">개설된 모둠 방이 없습니다. 왼쪽에서 새 모둠 방을 만들어 주세요.</div>';
    return;
  }

  grid.innerHTML = rooms
    .map((r) => {
      const badge = r.paused
        ? 'bg-rose-500/20 text-rose-300 border-rose-400/40'
        : r.status === '진행중'
          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
          : 'bg-slate-700 text-slate-300 border-slate-600';
      const code = escapeHtml(r.code);
      return `
        <div class="glass-light rounded-2xl p-4 flex flex-col justify-between gap-3">
          <div>
            <div class="flex items-center justify-between gap-2 mb-1">
              <h4 class="font-black text-white text-base truncate">${escapeHtml(r.name)}</h4>
              <span class="text-[11px] font-bold px-2 py-0.5 rounded-full border ${badge}">${escapeHtml(r.paused ? '일시정지' : r.status)}</span>
            </div>
            <div class="text-xs text-amber-300 font-bold tracking-widest mb-2">코드: ${code} • 최대 ${Number(r.maxPlayers)}인 • 조커 ${r.includeJoker ? 'O' : 'X'}</div>
            <div class="text-xs text-slate-300">참여자: ${r.players.length > 0 ? r.players.map(escapeHtml).join(', ') : '대기 중'}</div>
            <div class="text-[11px] text-slate-400 mt-0.5">현재 턴: ${escapeHtml(r.currentTurnName || '-')}</div>
          </div>
          <div class="grid grid-cols-2 gap-2 pt-2 border-t border-slate-700/60">
            <button type="button" data-action="qr" data-code="${code}" class="btn-game py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-bold">QR 보기</button>
            <button type="button" data-action="toggle-pause" data-code="${code}" class="btn-game py-2 rounded-xl ${r.paused ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-rose-600/80 hover:bg-rose-500'} text-white text-xs font-bold">${r.paused ? '▶ 재개' : '⏸ 일시정지'}</button>
            <button type="button" data-action="announce" data-code="${code}" class="btn-game py-2 rounded-xl bg-indigo-600/80 hover:bg-indigo-500 text-white text-xs font-bold">📢 공지</button>
            <button type="button" data-action="delete" data-code="${code}" class="btn-game py-2 rounded-xl bg-slate-800 hover:bg-rose-700 text-slate-300 hover:text-white text-xs font-bold">삭제</button>
          </div>
        </div>`;
    })
    .join('');
}

/** 같은 와이파이의 학생 기기가 열 수 있는 주소 (localhost로 열었다면 서버가 알려 준 LAN 주소) */
async function joinBaseUrl() {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return location.origin;
  try {
    const info = await (await fetch('/api/info')).json();
    if (info.lan && info.lan.length > 0) return info.lan[0];
  } catch {
    /* 서버 정보를 못 받으면 현재 주소 사용 */
  }
  return location.origin;
}

async function openQRModal(room) {
  $('qr-modal-title').textContent = room.name;
  $('qr-modal-code').textContent = `CODE: ${room.code}`;
  const url = `${await joinBaseUrl()}/?room=${room.code}`;
  $('qr-modal-url').textContent = url;
  $('qr-modal-img').src = `/api/qr?text=${encodeURIComponent(url)}`;
  show('modal-qr');
}

function openAnnounceModal(target, title) {
  announceTarget = target;
  $('announce-modal-title').textContent = title;
  $('announce-input').value = '';
  show('modal-announce');
}

export function bindTeacher() {
  $('btn-open-teacher').addEventListener('click', () => {
    switchScreen('teacher');
    show('teacher-auth');
    $('teacher-auth-error').classList.add('hidden');
    connect();
    setTimeout(() => $('teacher-pin').focus(), 50);
  });

  const submitPin = () => {
    $('teacher-auth-error').classList.add('hidden');
    send({ t: 'teacher_auth', pin: $('teacher-pin').value.trim() });
  };
  $('btn-teacher-auth').addEventListener('click', submitPin);
  $('teacher-pin').addEventListener('keydown', (e) => e.key === 'Enter' && submitPin());
  $('btn-teacher-auth-cancel').addEventListener('click', closeTeacher);
  $('btn-teacher-back').addEventListener('click', closeTeacher);

  $('btn-pause-all').addEventListener('click', () => send({ t: 'pause_all', paused: true }));
  $('btn-resume-all').addEventListener('click', () => send({ t: 'pause_all', paused: false }));
  $('btn-announce-all').addEventListener('click', () => openAnnounceModal('ALL', '전체 모둠 공지사항 발송'));

  $('btn-create-room').addEventListener('click', () => {
    send({
      t: 'room_create',
      name: $('teacher-room-name').value.trim(),
      maxPlayers: Number($('teacher-room-max').value),
      includeJoker: $('teacher-room-joker').checked,
      fillBots: $('teacher-room-fillbots').checked
    });
    $('teacher-room-name').value = '';
  });

  $('teacher-rooms-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const room = rooms.find((r) => r.code === btn.dataset.code);
    if (!room) return;
    switch (btn.dataset.action) {
      case 'qr':
        openQRModal(room);
        break;
      case 'toggle-pause':
        send({ t: 'room_pause', code: room.code, paused: !room.paused });
        break;
      case 'announce':
        openAnnounceModal(room.code, `[${room.name}] 공지사항 발송`);
        break;
      case 'delete':
        if (confirm(`"${room.name}" 방을 삭제할까요?\n진행 중인 게임이 끝나고 참가자는 방에서 나가게 됩니다.`)) {
          send({ t: 'room_delete', code: room.code });
        }
        break;
      default:
    }
  });

  $('btn-close-qr').addEventListener('click', () => hide('modal-qr'));
  $('btn-cancel-announce').addEventListener('click', () => hide('modal-announce'));
  $('btn-send-announce').addEventListener('click', () => {
    const text = $('announce-input').value.trim();
    if (!text) return;
    send({ t: 'announce', target: announceTarget, text });
    hide('modal-announce');
  });
}
