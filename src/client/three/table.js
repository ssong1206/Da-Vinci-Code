import { threeEnv, RAIL_WIDTH, RAIL_HEIGHT } from './env.js';

function createFeltTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(512, 512, 80, 512, 512, 680);
  grad.addColorStop(0, '#3b7a5c');
  grad.addColorStop(1, '#244f3c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  // 중앙 원형 장식선
  ctx.strokeStyle = 'rgba(255, 233, 180, 0.22)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(512, 512, 185, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  return tex;
}

/** 틸-블루 펠트 매트 + 월넛 원목 테두리 */
export function buildTableMesh() {
  const innerW = 24;
  const innerD = 18;

  const feltMat = new THREE.MeshStandardMaterial({ map: createFeltTexture(), roughness: 0.88, metalness: 0.04 });
  const feltMesh = new THREE.Mesh(new THREE.BoxGeometry(innerW, 0.4, innerD), feltMat);
  feltMesh.position.set(0, -0.2, 0);
  feltMesh.receiveShadow = true;
  threeEnv.tableGroup.add(feltMesh);

  const woodMat = new THREE.MeshStandardMaterial({ color: 0x5e3a20, roughness: 0.65, metalness: 0.08 });
  const railH = RAIL_HEIGHT + 0.4;
  const railY = RAIL_HEIGHT - railH / 2;

  const rail = (w, d, x, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, railH, d), woodMat);
    m.position.set(x, railY, z);
    m.receiveShadow = true;
    m.castShadow = true;
    return m;
  };

  threeEnv.tableGroup.add(
    rail(innerW + RAIL_WIDTH * 2, RAIL_WIDTH, 0, -(innerD / 2 + RAIL_WIDTH / 2)),
    rail(innerW + RAIL_WIDTH * 2, RAIL_WIDTH, 0, innerD / 2 + RAIL_WIDTH / 2),
    rail(RAIL_WIDTH, innerD, -(innerW / 2 + RAIL_WIDTH / 2), 0),
    rail(RAIL_WIDTH, innerD, innerW / 2 + RAIL_WIDTH / 2, 0)
  );
}
