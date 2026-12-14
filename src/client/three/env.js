/** 3D 장면의 공유 상수와 객체 보관소 (THREE는 index.html이 로드한 전역 객체) */

export const TILE_W = 1.23;
export const TILE_H = 1.83;
export const TILE_D = 0.51;
export const RAIL_WIDTH = 2.3;
export const RAIL_HEIGHT = 0.55;

export const threeEnv = {
  ready: false,
  scene: null,
  camera: null,
  renderer: null,
  raycaster: null,
  pointer: null,
  tableGroup: null,
  deckGroup: null,
  handsGroup: null,
  nameplatesGroup: null,
  diceGroup: null,
  interactiveMeshes: [],
  // uid -> { mesh, targetPos, targetRot, startPos, startRot, mode, progress, duration, lift, revealFlash, onComplete, retarget }
  tileMeshesMap: new Map(),
  diceMeshes: [],
  diceKey: '',
  hoveredMesh: null,
  textureCache: new Map(),
  clock: null
};

/** 메시와 (선택적으로) 텍스처를 해제해 GPU 메모리 누수를 막는다 */
export function disposeObject(obj, { maps = false } = {}) {
  obj.traverse?.((child) => {
    child.geometry?.dispose?.();
    const mats = Array.isArray(child.material) ? child.material : child.material ? [child.material] : [];
    mats.forEach((m) => {
      if (maps) m.map?.dispose?.();
      m.dispose?.();
    });
  });
}

/** 그룹의 자식을 모두 제거하고 해제한다 */
export function clearGroup(group, opts) {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    disposeObject(child, opts);
  }
}
