/**
 * 게임 시야(view)를 3D 장면에 반영한다.
 * 타일 메시는 uid로 재사용하고, 위치가 바뀐 타일만 부드럽게 이동시킨다.
 */
import { threeEnv, TILE_D, clearGroup, disposeObject } from './env.js';
import { createTileMesh, updateTileMeshFace, createNameplateMesh } from './tiles.js';
import { computeTileTransform, getSeatLayout, displaySeat } from './layout.js';

function rebuildDeckStack(view) {
  clearGroup(threeEnv.deckGroup);

  const buildStack = (color, count, xPos) => {
    if (count <= 0) return;
    const layers = Math.min(count, 8);
    for (let i = 0; i < layers; i++) {
      const mesh = createTileMesh({ color, value: null }, false);
      mesh.rotation.set(Math.PI / 2, 0, 0); // 뒷면이 위로
      mesh.position.set(xPos, TILE_D / 2 + i * (TILE_D * 0.55), 0);
      if (i === layers - 1) {
        mesh.userData = { ...mesh.userData, type: 'DECK', color };
        threeEnv.interactiveMeshes.push(mesh);
      }
      threeEnv.deckGroup.add(mesh);
    }
  };

  buildStack('black', view.deckCounts.black, -2.0);
  buildStack('white', view.deckCounts.white, 2.0);
}

/** 이미 있는 타일의 목표 위치를 바꾼다. 드로우 애니메이션 중이면 끝난 뒤에 적용한다. */
function retarget(entry, tf, flash) {
  if (entry.mode === 'DRAW_ARC' || entry.mode === 'DRAW_STAND') {
    entry.retarget = { pos: tf.pos.clone(), rot: tf.rot.clone(), flash };
    return;
  }
  slideTo(entry, tf, flash);
}

export function slideTo(entry, tf, flash) {
  entry.startPos.copy(entry.mesh.position);
  entry.startRot.copy(entry.mesh.rotation);
  entry.targetPos.copy(tf.pos);
  entry.targetRot.copy(tf.rot);
  entry.mode = 'SLIDE';
  entry.progress = 0;
  entry.duration = flash ? 0.42 : 0.32;
  if (flash) entry.revealFlash = 1.0;
  entry.retarget = null;
}

function newEntry(mesh, tf) {
  return {
    mesh,
    startPos: tf.pos.clone(),
    targetPos: tf.pos.clone(),
    startRot: tf.rot.clone(),
    targetRot: tf.rot.clone(),
    mode: 'IDLE',
    progress: 1,
    duration: 0.35,
    lift: 0,
    revealFlash: 0,
    onComplete: null,
    retarget: null
  };
}

function moved(entry, tf) {
  return (
    entry.targetPos.distanceTo(tf.pos) > 0.05 ||
    Math.abs(entry.targetRot.x - tf.rot.x) > 0.05 ||
    Math.abs(entry.targetRot.y - tf.rot.y) > 0.05
  );
}

/**
 * @param {object} view engine.makeView 결과
 * @param {{revealedUids?:Set<string>, onDrawArrive?:(tile:object)=>void}} [options]
 */
export function sync3DTable(view, options = {}) {
  if (!threeEnv.ready) return;
  const flashSet = options.revealedUids || new Set();

  threeEnv.interactiveMeshes = [];
  rebuildDeckStack(view);

  // 닉네임 명패
  clearGroup(threeEnv.nameplatesGroup, { maps: true });
  const gameOn = view.phase !== 'GAMEOVER' && view.phase !== 'SETUP' && view.phase !== 'DICE' && view.phase !== 'DIRECTION';
  view.players.forEach((p, seat) => {
    const layout = getSeatLayout(view.players.length, displaySeat(view, seat));
    const plate = createNameplateMesh(p.name, gameOn && seat === view.turnIndex, p.eliminated, p.away);
    plate.position.set(layout.namePos.x, layout.namePos.y, layout.namePos.z);
    plate.rotation.set(-Math.PI / 2, 0, layout.namePos.rotZ);
    threeEnv.nameplatesGroup.add(plate);
  });

  const activeUids = new Set();

  // 각 플레이어의 손패
  view.players.forEach((p, seat) => {
    p.hand.forEach((tile, tIdx) => {
      activeUids.add(tile.uid);
      const showFront = tile.value !== null; // 내 타일이거나 공개된 타일
      const tf = computeTileTransform(view, seat, tIdx, p.hand.length, tile.revealed, false);
      let entry = threeEnv.tileMeshesMap.get(tile.uid);

      if (!entry) {
        const mesh = createTileMesh(tile, showFront);
        mesh.position.copy(tf.pos);
        mesh.rotation.copy(tf.rot);
        threeEnv.handsGroup.add(mesh);
        entry = newEntry(mesh, tf);
        threeEnv.tileMeshesMap.set(tile.uid, entry);
      } else {
        updateTileMeshFace(entry.mesh, tile, showFront);
        if (moved(entry, tf)) retarget(entry, tf, flashSet.has(tile.uid));
      }

      entry.mesh.userData = { ...entry.mesh.userData, type: 'HAND_TILE', seat, tileIdx: tIdx, uid: tile.uid };
      threeEnv.interactiveMeshes.push(entry.mesh);
    });
  });

  // 방금 뽑은 타일 (아직 손패에 들어가지 않음)
  const pt = view.pendingTile;
  if (pt) {
    const seat = view.turnIndex;
    const owner = view.players[seat];
    activeUids.add(pt.uid);
    const showFront = pt.value !== null;
    const tf = computeTileTransform(view, seat, owner.hand.length, owner.hand.length, pt.revealed, true);
    let entry = threeEnv.tileMeshesMap.get(pt.uid);

    if (!entry) {
      // 중앙 더미에서 뒷면이 위로 향한 채 포물선으로 날아와 세워진다
      const deckX = pt.color === 'black' ? -2.0 : 2.0;
      const startPos = new THREE.Vector3(deckX, 1.5, 0);
      const startRot = new THREE.Euler(Math.PI / 2, 0, 0, 'YXZ');
      const mesh = createTileMesh(pt, false);
      mesh.position.copy(startPos);
      mesh.rotation.copy(startRot);
      threeEnv.handsGroup.add(mesh);

      entry = {
        ...newEntry(mesh, tf),
        startPos,
        startRot,
        mode: 'DRAW_ARC',
        progress: 0,
        duration: 0.55,
        tileRef: pt,
        onComplete: options.onDrawArrive ? () => options.onDrawArrive(pt) : null
      };
      threeEnv.tileMeshesMap.set(pt.uid, entry);
    } else {
      entry.tileRef = pt;
      if (entry.mode === 'IDLE' || entry.mode === 'SLIDE') updateTileMeshFace(entry.mesh, pt, showFront);
      if (moved(entry, tf)) retarget(entry, tf, flashSet.has(pt.uid));
    }
    entry.mesh.userData = { ...entry.mesh.userData, type: 'PENDING_TILE', seat, uid: pt.uid };
  }

  // 더 이상 존재하지 않는 타일 제거
  for (const [uid, entry] of threeEnv.tileMeshesMap.entries()) {
    if (!activeUids.has(uid)) {
      threeEnv.handsGroup.remove(entry.mesh);
      disposeObject(entry.mesh);
      threeEnv.tileMeshesMap.delete(uid);
    }
  }
}

export function clear3DTable() {
  if (!threeEnv.ready) return;
  for (const entry of threeEnv.tileMeshesMap.values()) {
    threeEnv.handsGroup.remove(entry.mesh);
    disposeObject(entry.mesh);
  }
  threeEnv.tileMeshesMap.clear();
  clearGroup(threeEnv.nameplatesGroup, { maps: true });
  clearGroup(threeEnv.diceGroup, { maps: true });
  clearGroup(threeEnv.deckGroup);
  threeEnv.diceMeshes = [];
  threeEnv.diceKey = '';
  threeEnv.interactiveMeshes = [];
}
