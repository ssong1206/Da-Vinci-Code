/**
 * 동물 캐릭터 선택기. 로비(싱글·학생 입장)와 대기실에서 같은 선택값을 공유한다.
 * 선택은 이 기기에 기억해 두었다가 다음에도 같은 동물로 시작한다.
 */
import { el } from '../dom.js';
import { CHARACTERS, CHARACTERS_ENABLED, cleanAvatar, getCharacter, readyAvatars } from '../../shared/characters.js';

const STORE_KEY = 'dvc.avatar';

/** 캐릭터 그림 주소 (포즈 파일 이름 = 포즈) */
export const avatarSrc = (id, pose = 'idle') => `./assets/characters/${id}/${pose}.webp`;

const mounted = new Set(); // { container, onChange }

function load() {
  let saved = null;
  try {
    saved = cleanAvatar(localStorage.getItem(STORE_KEY));
  } catch {
    // 저장소를 못 쓰는 환경 (사생활 보호 모드 등)
  }
  return saved && getCharacter(saved)?.ready ? saved : (readyAvatars()[0] ?? null);
}

let selected = null;

/** 지금 고른 캐릭터 id (고를 수 있는 캐릭터가 없으면 null) */
export function getAvatar() {
  if (!CHARACTERS_ENABLED) return null;
  if (selected === null) selected = load();
  return selected;
}

function render({ container }) {
  const current = getAvatar();
  container.replaceChildren();
  CHARACTERS.forEach((c) => {
    const picked = c.ready && c.id === current;
    const btn = el(
      'button',
      [
        'avatar-card btn-game relative flex flex-col items-center gap-1 rounded-xl p-1.5 border transition',
        picked ? 'bg-amber-500/20 border-amber-400' : 'bg-slate-900/70 border-slate-700',
        c.ready ? 'hover:border-amber-300/70' : 'opacity-50 cursor-not-allowed'
      ].join(' ')
    );
    btn.type = 'button';
    btn.dataset.avatar = c.id;
    btn.disabled = !c.ready;
    btn.setAttribute('aria-pressed', String(picked));
    btn.title = c.ready ? c.name : `${c.name} (준비 중)`;

    const frame = el('span', 'avatar-thumb block w-full aspect-square rounded-lg overflow-hidden bg-slate-950/60');
    if (c.ready) {
      const img = el('img', 'w-full h-full object-cover object-top');
      img.src = avatarSrc(c.id);
      img.alt = c.name;
      img.draggable = false;
      frame.appendChild(img);
    } else {
      frame.appendChild(el('span', 'flex w-full h-full items-center justify-center text-2xl text-slate-600 font-black', '?'));
    }
    btn.appendChild(frame);
    btn.appendChild(el('span', 'text-[10px] font-black leading-none text-slate-200', c.ready ? c.name : '준비 중'));
    btn.addEventListener('click', () => choose(c.id));
    container.appendChild(btn);
  });
}

function choose(id) {
  const c = getCharacter(id);
  if (!c?.ready || id === selected) return;
  selected = id;
  try {
    localStorage.setItem(STORE_KEY, id);
  } catch {
    // 기억은 못 해도 이번 선택은 유효하다
  }
  mounted.forEach((m) => {
    render(m);
    m.onChange?.(id);
  });
}

/**
 * 컨테이너 안에 선택기를 그린다. 이미 그려진 선택기는 함께 갱신된다.
 * @param {HTMLElement} container
 * @param {{onChange?:(id:string)=>void}} [opts]
 */
export function mountPicker(container, opts = {}) {
  if (!CHARACTERS_ENABLED) {
    // 선택기와 그 제목(바로 앞 label, 또는 부모 안의 안내 문구)까지 통째로 숨긴다
    (container.closest('[data-picker-block]') || container.parentElement)?.classList.add('hidden');
    return null;
  }
  const entry = { container, onChange: opts.onChange };
  mounted.add(entry);
  render(entry);
  return entry;
}
