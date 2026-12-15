/**
 * 좌석 연출: 각 자리에 동물 캐릭터를 앉히고, 게임 이벤트에 맞춰 표정(포즈)을 바꾸고
 * 앞발이 타일을 뽑거나 내려놓고 상대를 가리키는 모습을 보여 준다.
 *
 * 규칙과는 무관한 순수 화면 효과다. 시야(view)와 이벤트만 읽고, 게임 상태는 바꾸지 않는다.
 *
 * 층 구조 (아래 → 위)
 *   #seat-actors-back  : 3D 캔버스보다 뒤. 위·좌·우 상대가 "테이블 뒤에 앉은" 것처럼 테이블 테두리에 가려진다.
 *   canvas             : 투명 배경의 3D 테이블 (술집 배경 그림 위에 얹힌다)
 *   #seat-actors-front : 3D 캔버스보다 앞. 내 캐릭터와 모든 앞발 연출.
 */
import { $ } from '../dom.js';
import { threeEnv } from '../three/env.js';
import { displaySeat, getSeatLayout } from '../three/layout.js';
import { CHARACTERS_ENABLED, getCharacter, POSES, SIDE_POSES } from '../../shared/characters.js';
import { avatarSrc } from '../ui/characterPicker.js';

const HAND_SCALE = 0.42; // 앞발 그림은 몸 그림보다 크게 그려져 있어 줄여서 쓴다.
const HOLD_MS = { cheer: 1500, shocked: 1500, defeated: 1500 };

/** seat -> { seat, root, body, hand, tile, avatar, base, shown, hold, handAnim, lastColor, world } */
const actors = new Map();
let lastPlayerCount = 0;

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------ 좌표 ------------------------------ */

function toScreen(x, y, z) {
  const v = new THREE.Vector3(x, y, z).project(threeEnv.camera);
  return { x: ((v.x + 1) / 2) * window.innerWidth, y: ((1 - v.y) / 2) * window.innerHeight };
}

function pxPerUnit(x, y, z) {
  const a = toScreen(x - 1, y, z);
  const b = toScreen(x + 1, y, z);
  return Math.abs(b.x - a.x) / 2;
}

/**
 * 표시 좌석(0=아래, 1=왼쪽, 2=위, 3=오른쪽 — 인원수에 따라 다름)별 캐릭터 자리.
 * anchor: 몸 그림 아래 가운데가 놓일 3D 좌표, width: 3D 단위의 몸 너비
 */
function placement(layout) {
  if (layout.rotY === Math.PI) return { side: 'top', anchor: [0, 0.9, -9.6], width: 9, flip: false, back: true };
  if (layout.rotY === -Math.PI / 2) return { side: 'left', anchor: [-17.4, 0.6, 2.6], width: 8, flip: true, back: true };
  if (layout.rotY === Math.PI / 2) return { side: 'right', anchor: [17.4, 0.6, 2.6], width: 8, flip: false, back: true };
  return { side: 'bottom', anchor: [13.6, 0.9, 15.0], width: 8.6, flip: false, back: false };
}

/** 앞발이 향할 화면 좌표: 타일 줄(좌석)과 중앙 더미 */
function seatPoint(view, seat) {
  const layout = getSeatLayout(view.players.length, displaySeat(view, seat));
  return toScreen(layout.x, 0.6, layout.z);
}
const deckPoint = () => toScreen(0, 0.6, 0);

/* ------------------------------ 생성/배치 ------------------------------ */

function makeActor(seat, avatar, back, side) {
  const root = document.createElement('div');
  root.className = 'seat-actor';
  root.dataset.seat = String(seat);
  root.dataset.avatar = avatar;
  const body = document.createElement('img');
  body.className = 'actor-body';
  body.draggable = false;
  body.alt = '';
  root.appendChild(body);

  const hand = document.createElement('div');
  hand.className = 'actor-hand hidden';
  const handImg = document.createElement('img');
  handImg.draggable = false;
  handImg.alt = '';
  const tile = document.createElement('span');
  tile.className = 'actor-tile hidden';
  hand.append(handImg, tile);

  $(back ? 'seat-actors-back' : 'seat-actors-front').appendChild(root);
  $('seat-actors-front').appendChild(hand);
  const actor = { seat, root, body, hand, handImg, tile, avatar, side, refW: 0, base: 'idle', shown: null, hold: null, handAnim: null, lastColor: 'black', world: null };

  // 포즈마다 그림 크기가 다르므로 idle 컷의 너비를 기준으로 비율을 맞춘다 (머리 크기가 들쭉날쭉해 보이지 않게).
  // 동물마다 원본 해상도가 다를 수 있어 기준은 동물별 idle 이다.
  const fit = () => {
    if (actor.refW && !['reach', 'grip', 'point'].includes(body.dataset.pose)) {
      body.style.width = `${(body.naturalWidth / actor.refW) * 100}%`;
    }
  };
  body.addEventListener('load', fit);
  const probe = new Image(); // 기준이 되는 idle 그림의 크기를 먼저 알아 둔다
  probe.onload = () => {
    actor.refW = probe.naturalWidth;
    fit();
  };
  probe.src = poseSrc(actor, 'idle');
  const bodyPoses = side ? SIDE_POSES : POSES.filter((p) => !['reach', 'grip', 'point'].includes(p));
  [...bodyPoses, 'reach', 'grip', 'point'].forEach((pose) => {
    const warm = new Image(); // 미리 받아 두어 포즈가 바뀔 때 깜빡이지 않게
    warm.src = poseSrc(actor, pose);
  });
  return actor;
}

function removeActor(a) {
  clearTimeout(a.hold?.timer);
  a.handAnim?.cancel();
  a.root.remove();
  a.hand.remove();
}

/** 이 자리에서 쓸 그림 주소. 옆자리이고 옆모습 그림이 있으면 옆모습을 쓴다. */
function poseSrc(a, pose) {
  const sideBody = a.side && SIDE_POSES.includes(pose);
  return avatarSrc(a.avatar, sideBody ? `side-${pose}` : pose);
}

function setPose(a, pose) {
  if (a.shown === pose) return;
  a.shown = pose;
  a.body.src = poseSrc(a, pose);
  a.body.dataset.pose = pose;
  a.root.classList.remove('pose-pop');
  void a.root.offsetWidth; // 애니메이션을 다시 시작하기 위한 리플로우
  a.root.classList.add('pose-pop');
}

/** 화면 크기가 바뀌거나 시야가 바뀌면 자리를 다시 잡는다 */
export function layoutSeatActors() {
  if (!threeEnv.camera) return;
  actors.forEach((a) => {
    const p = a.world;
    if (!p) return;
    const [ax, ay, az] = p.anchor;
    const at = toScreen(ax, ay, az);
    const ppu = pxPerUnit(ax, ay, az);
    const width = Math.min(Math.max(p.width * ppu, 90), window.innerWidth * 0.3);
    Object.assign(a.root.style, {
      left: `${at.x}px`,
      top: `${at.y}px`,
      width: `${width}px`
    });
    a.root.dataset.side = p.side;
    a.root.classList.toggle('flip', p.flip);
    a.bodyWidth = width;
  });
}

/** 현재 시야에 맞춰 좌석별 캐릭터를 만들고 기본 포즈를 정한다 */
export function syncSeatActors(view) {
  if (!CHARACTERS_ENABLED || !threeEnv.camera) return;
  const n = view.players.length;
  if (n !== lastPlayerCount) {
    clearSeatActors();
    lastPlayerCount = n;
  }

  view.players.forEach((p, seat) => {
    const ch = getCharacter(p.avatar);
    if (!ch?.ready) return; // 그림이 없는 캐릭터는 그리지 않는다
    const layout = getSeatLayout(n, displaySeat(view, seat));
    const place = placement(layout);

    const wantsSide = (place.side === 'left' || place.side === 'right') && Boolean(ch.side);
    let a = actors.get(seat);
    if (a && (a.avatar !== p.avatar || a.side !== wantsSide)) {
      removeActor(a);
      actors.delete(seat);
      a = null;
    }
    if (!a) {
      a = makeActor(seat, p.avatar, place.back, wantsSide);
      actors.set(seat, a);
    }
    a.world = place;
    a.base = baseOf(view, seat);
    a.root.classList.toggle('is-turn', view.turnIndex === seat && !['DICE', 'SETUP', 'GAMEOVER'].includes(view.phase));
    a.root.classList.toggle('is-out', Boolean(p.eliminated));
    if (!a.hold) setPose(a, a.base);
  });
  layoutSeatActors();
}

/** 이벤트와 상관없이 지금 상태만으로 정해지는 기본 포즈 */
function baseOf(view, seat) {
  const p = view.players[seat];
  if (view.phase === 'GAMEOVER') return view.winner === seat ? 'cheer' : 'defeated';
  if (p.eliminated) return 'defeated';
  const playing = ['DRAW', 'GUESS', 'DECIDE', 'PLACE_PENDING', 'PLACE_REVEALED_JOKER', 'PENALTY_REVEAL'].includes(view.phase);
  return playing && view.turnIndex === seat ? 'thinking' : 'idle';
}

/* ------------------------------ 이벤트 연출 ------------------------------ */

/** 잠깐 이 포즈를 보여 주고 기본 포즈로 돌아온다 */
function hold(a, pose, ms = HOLD_MS[pose] ?? 1400) {
  clearTimeout(a.hold?.timer);
  setPose(a, pose);
  a.hold = {
    pose,
    timer: setTimeout(() => {
      a.hold = null;
      setPose(a, a.base);
    }, ms)
  };
}

/**
 * 앞발 연출. 몸 가운데 아래쪽에서 목표 지점을 향해 뻗었다가 돌아온다.
 * @param {'reach'|'grip'|'point'} pose
 * @param {{x:number,y:number}} target 화면 좌표
 */
function playHand(a, pose, target, { tileColor = null, ms = 1100 } = {}) {
  if (!a.bodyWidth) return;
  a.handAnim?.cancel();
  const rect = a.root.getBoundingClientRect();
  const ox = rect.left + rect.width * 0.5;
  const oy = rect.top + rect.height * 0.62;
  const dx = target.x - ox;
  const dy = target.y - oy;
  const dist = Math.hypot(dx, dy) || 1;
  const reachFraction = Math.min(0.62, 320 / dist); // 너무 멀리 날아가지 않게
  const angle = Math.atan2(dy, dx); // 앞발 그림은 손가락이 왼쪽(π)을 향한다.
  const spin = angle - Math.PI;

  a.handImg.src = poseSrc(a, pose);
  const width = a.bodyWidth * HAND_SCALE * (pose === 'grip' ? 0.9 : 1);
  Object.assign(a.hand.style, {
    width: `${width}px`,
    left: `${ox - width}px`, // 오른쪽(손목)이 출발점에 오도록
    top: `${oy - width * 0.35}px`
  });
  a.tile.classList.toggle('hidden', pose !== 'grip');
  a.tile.dataset.color = tileColor ?? a.lastColor;
  a.hand.classList.remove('hidden');

  const tx = dx * reachFraction;
  const ty = dy * reachFraction;
  const rot = `rotate(${spin}rad)`;
  if (reduceMotion()) {
    a.hand.style.transform = `translate(${tx}px, ${ty}px) ${rot}`;
    a.handAnim = a.hand.animate([{ opacity: 1 }, { opacity: 1 }], { duration: ms });
  } else {
    a.handAnim = a.hand.animate(
      [
        { transform: `translate(0px, 0px) ${rot} scale(0.6)`, opacity: 0, offset: 0 },
        { transform: `translate(${tx}px, ${ty}px) ${rot} scale(1)`, opacity: 1, offset: 0.32 },
        { transform: `translate(${tx}px, ${ty}px) ${rot} scale(1)`, opacity: 1, offset: 0.72 },
        { transform: `translate(0px, 0px) ${rot} scale(0.6)`, opacity: 0, offset: 1 }
      ],
      { duration: ms, easing: 'ease-in-out' }
    );
  }
  const anim = a.handAnim;
  anim.onfinish = () => {
    if (a.handAnim === anim) a.hand.classList.add('hidden');
  };
  anim.oncancel = () => {};
}

/** 이번 갱신에 들어온 게임 이벤트를 연출로 바꾼다 */
export function playSeatEvents(view, events) {
  if (!CHARACTERS_ENABLED || !threeEnv.camera) return;
  layoutSeatActors();
  const at = (seat) => actors.get(seat);

  events.forEach((ev) => {
    const a = at(ev.seat);
    switch (ev.type) {
      case 'draw':
        if (a) {
          a.lastColor = ev.color;
          playHand(a, 'reach', deckPoint());
        }
        break;
      case 'guess': {
        const target = at(ev.targetSeat);
        if (a) playHand(a, 'point', seatPoint(view, ev.targetSeat), { ms: 1000 });
        if (ev.correct) {
          if (a) hold(a, 'cheer');
          if (target) hold(target, 'shocked');
        } else {
          if (a) hold(a, 'shocked');
          if (target) hold(target, 'cheer', 1200);
        }
        break;
      }
      case 'pendingRevealed':
      case 'penaltyReveal':
        if (a) hold(a, 'shocked');
        break;
      case 'placed':
      case 'jokerPlaced':
        if (a) playHand(a, 'grip', seatPoint(view, ev.seat), { ms: 1000 });
        break;
      default:
    }
  });
}

/** 새 게임이나 화면을 떠날 때 모두 지운다 */
export function clearSeatActors() {
  actors.forEach(removeActor);
  actors.clear();
  lastPlayerCount = 0;
}

/** 테스트와 디버그용: 지금 좌석별로 보이는 포즈 */
export function describeSeatActors() {
  return [...actors.values()].map((a) => ({ seat: a.seat, avatar: a.avatar, pose: a.shown, held: Boolean(a.hold) }));
}
