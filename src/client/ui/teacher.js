/**
 * 교사 대시보드. 서버에 PIN으로 인증한 뒤 방 생성/삭제, 일시정지, 공지, QR 공유를 한다.
 * 방 이름·참가자 이름은 학생이 정할 수 있는 값이므로 HTML에 넣기 전에 반드시 이스케이프한다.
 */
import { $, show, hide, toggle, escapeHtml } from '../dom.js';
import { switchScreen } from '../screens.js';
import { detectBackend } from '../net/backend.js';
import { createTeacherBackend } from '../net/teacherBackends.js';

let backend = null;
let rooms = [];
let announceTarget = 'ALL';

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

async function openTeacher() {
  switchScreen('teacher');
  $('teacher-auth-error').classList.add('hidden');
  setBadge('연결 중', 'warn');

  const kind = await detectBackend();
  backend = await createTeacherBackend(kind, {
    onStatus: setBadge,
    onAuthed: () => {
      hide('teacher-auth');
      $('teacher-pin').value = '';
      $('teacher-host-note').classList.toggle('hidden', backend.requiresPin);
    },
    onAuthError: (text) => {
      // PIN이 필요 없는 방식(Firebase)에서는 PIN 입력칸 없이 오류만 보여 준다
      const needsPin = backend?.requiresPin ?? true;
      toggle('teacher-pin', needsPin);
      toggle('btn-teacher-auth', needsPin);
      toggle('teacher-auth-desc', needsPin);
      show('teacher-auth');
      showAuthError(text);
    },
    onDisconnected: () => {
      if (!$('screen-teacher').classList.contains('hidden')) show('teacher-auth');
    },
    onRooms: (list) => {
      rooms = list;
      renderRooms();
    }
  });

  if (backend.requiresPin) {
    show('teacher-auth');
    setTimeout(() => $('teacher-pin').focus(), 50);
  } else {
    hide('teacher-auth');
  }
  backend.connect();
}

function closeTeacher() {
  backend?.close();
  backend = null;
  rooms = [];
  hide('teacher-auth');
  $('teacher-host-note').classList.add('hidden');
  switchScreen('lobby');
}

function renderRooms() {
  const grid = $('teacher-rooms-grid');
  $('teacher-room-count').textContent = String(rooms.length);
  if (rooms.length === 0) {
    grid.dataset.html = '';
    grid.innerHTML =
      '<div class="col-span-full glass-light rounded-2xl p-8 text-center text-slate-400 text-sm">개설된 모둠 방이 없습니다. 왼쪽에서 새 모둠 방을 만들어 주세요.</div>';
    return;
  }

  const html = rooms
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
  // 방 상태가 그대로면 다시 그리지 않는다 (그리는 도중에 버튼이 바뀌어 클릭이 사라지는 것을 막는다)
  if (grid.dataset.html === html) return;
  grid.dataset.html = html;
  grid.innerHTML = html;
}

async function openQRModal(room) {
  $('qr-modal-title').textContent = room.name;
  $('qr-modal-code').textContent = `CODE: ${room.code}`;
  const url = await backend.joinUrl(room.code);
  $('qr-modal-url').textContent = url;
  $('qr-modal-img').src = await backend.qrSrc(url);
  show('modal-qr');
}

function openAnnounceModal(target, title) {
  announceTarget = target;
  $('announce-modal-title').textContent = title;
  $('announce-input').value = '';
  show('modal-announce');
}

export function bindTeacher() {
  $('btn-open-teacher').addEventListener('click', openTeacher);

  const submitPin = () => {
    $('teacher-auth-error').classList.add('hidden');
    backend?.auth($('teacher-pin').value.trim());
  };
  $('btn-teacher-auth').addEventListener('click', submitPin);
  $('teacher-pin').addEventListener('keydown', (e) => e.key === 'Enter' && submitPin());
  $('btn-teacher-auth-cancel').addEventListener('click', closeTeacher);
  $('btn-teacher-back').addEventListener('click', closeTeacher);

  $('btn-pause-all').addEventListener('click', () => backend?.pauseAll(true));
  $('btn-resume-all').addEventListener('click', () => backend?.pauseAll(false));
  $('btn-announce-all').addEventListener('click', () => openAnnounceModal('ALL', '전체 모둠 공지사항 발송'));

  $('btn-create-room').addEventListener('click', () => {
    backend?.createRoom({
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
        backend?.setPaused(room.code, !room.paused);
        break;
      case 'announce':
        openAnnounceModal(room.code, `[${room.name}] 공지사항 발송`);
        break;
      case 'delete':
        if (confirm(`"${room.name}" 방을 삭제할까요?\n진행 중인 게임이 끝나고 참가자는 방에서 나가게 됩니다.`)) {
          backend?.deleteRoom(room.code);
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
    backend?.announce(announceTarget, text);
    hide('modal-announce');
  });
}
