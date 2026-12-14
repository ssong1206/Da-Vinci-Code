import { threeEnv, clearGroup } from './env.js';
import { displaySeat } from './layout.js';

function createDiceMesh(resultNum) {
  const mats = [1, 2, 3, 4, 5, 6].map((n) => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 120, 120);
    ctx.fillStyle = n === 1 ? '#e11d48' : '#0f172a';
    ctx.font = '900 72px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(n), 64, 68);
    return new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(c), roughness: 0.35 });
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.5, 1.5), mats);
  mesh.castShadow = true;
  return mesh;
}

/**
 * 주사위 결과를 3D로 보여 준다 (DICE/DIRECTION 단계에서만).
 * 이미 굴린 주사위는 유지하고, 새로 나온 값만 떨어뜨린다.
 */
export function syncDice(view) {
  if (!threeEnv.ready) return;
  const visible = view.dice && (view.phase === 'DICE' || view.phase === 'DIRECTION');
  if (!visible) {
    if (threeEnv.diceMeshes.length > 0) {
      clearGroup(threeEnv.diceGroup, { maps: true });
      threeEnv.diceMeshes = [];
    }
    return;
  }

  const wanted = new Map();
  view.dice.rolls.forEach((value, seat) => {
    if (value !== null) wanted.set(`${view.dice.round}:${seat}:${value}`, { seat, value });
  });

  // 더 이상 필요 없는 주사위(동점으로 다시 굴림 등) 제거
  threeEnv.diceMeshes = threeEnv.diceMeshes.filter((d) => {
    if (wanted.has(d.id)) return true;
    threeEnv.diceGroup.remove(d.mesh);
    d.mesh.geometry.dispose();
    d.mesh.material.forEach((m) => {
      m.map?.dispose();
      m.dispose();
    });
    return false;
  });

  const n = view.players.length;
  wanted.forEach(({ seat, value }, id) => {
    if (threeEnv.diceMeshes.some((d) => d.id === id)) return;
    const mesh = createDiceMesh(value);
    const xOff = (displaySeat(view, seat) - (n - 1) / 2) * 2.4;
    mesh.position.set(xOff, 3.5, 3.0);
    threeEnv.diceGroup.add(mesh);
    threeEnv.diceMeshes.push({
      id,
      mesh,
      targetPos: new THREE.Vector3(xOff, 0.78, 3.0),
      targetRot: new THREE.Euler(0, 0, 0),
      elapsed: 0,
      duration: 0.9
    });
  });
}
