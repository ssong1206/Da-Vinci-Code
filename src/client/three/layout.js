import { RAIL_HEIGHT, TILE_D, TILE_H } from './env.js';

/**
 * 화면상의 좌석 번호. 내 좌석은 항상 0(아래쪽)이 되도록 돌려서,
 * 여러 명이 접속해도 각자 자기 패가 자기 앞에 보인다.
 */
export function displaySeat(view, seat) {
  const n = view.players.length;
  const me = view.mySeat ?? 0;
  return (((seat - me) % n) + n) % n;
}

/** 표시 좌석별 위치/방향. 명시적 내향 벡터(inX, inZ)로 공개 타일을 보드 안쪽에 눕힌다. */
export function getSeatLayout(playerCount, displayIdx) {
  const bottomSeat = {
    x: 0, z: 7.3, rotY: 0, inX: 0, inZ: -1,
    namePos: { x: 0, y: RAIL_HEIGHT + 0.03, z: 10.15, rotZ: 0 }
  };
  const topSeat = {
    x: 0, z: -7.3, rotY: Math.PI, inX: 0, inZ: 1,
    namePos: { x: 0, y: RAIL_HEIGHT + 0.03, z: -10.15, rotZ: 0 }
  };
  const leftSeat = {
    x: -10.1, z: 0, rotY: -Math.PI / 2, inX: 1, inZ: 0,
    namePos: { x: -13.15, y: RAIL_HEIGHT + 0.03, z: 0, rotZ: -Math.PI / 2 }
  };
  const rightSeat = {
    x: 10.1, z: 0, rotY: Math.PI / 2, inX: -1, inZ: 0,
    namePos: { x: 13.15, y: RAIL_HEIGHT + 0.03, z: 0, rotZ: Math.PI / 2 }
  };

  if (playerCount === 2) return displayIdx === 0 ? bottomSeat : topSeat;
  if (playerCount === 3) return [bottomSeat, leftSeat, rightSeat][displayIdx] || bottomSeat;
  return [bottomSeat, leftSeat, topSeat, rightSeat][displayIdx] || bottomSeat;
}

export function computeTileTransform(view, seat, tileIdx, totalTiles, isRevealed, isPending) {
  const layout = getSeatLayout(view.players.length, displaySeat(view, seat));
  const spacing = Math.min(1.52, 11.5 / Math.max(totalTiles, 1));
  const offset = isPending
    ? ((totalTiles - 1) * spacing) / 2 + 1.85
    : (tileIdx - (totalTiles - 1) / 2) * spacing;

  const cosR = Math.cos(layout.rotY);
  const sinR = Math.sin(layout.rotY);
  let wx = layout.x + offset * cosR;
  let wz = layout.z - offset * sinR;

  let wy = TILE_H / 2;
  let rotX = 0;
  const rotY = layout.rotY;

  if (isRevealed) {
    wx += layout.inX * 1.75;
    wz += layout.inZ * 1.75;
    wy = TILE_D / 2 + 0.02;
    rotX = -Math.PI / 2;
  }

  return {
    pos: new THREE.Vector3(wx, wy, wz),
    rot: new THREE.Euler(rotX, rotY, 0, 'YXZ')
  };
}
