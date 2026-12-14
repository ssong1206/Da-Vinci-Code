import { threeEnv, TILE_W, TILE_H, TILE_D } from './env.js';

/**
 * 타일 면 텍스처. 뒷면은 숫자와 무관하므로 색깔만으로 캐시한다
 * (숨겨진 타일의 value는 클라이언트에 없다 — null).
 */
export function getTileFaceTexture(color, value, isFront) {
  const key = isFront ? `${color}_${value}_F` : `${color}_B`;
  if (threeEnv.textureCache.has(key)) return threeEnv.textureCache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');

  const isBlack = color === 'black';
  const bg = isBlack ? '#2b3648' : '#f8fafc';
  const border = isBlack ? '#4b5c75' : '#b8c7d9';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 384);

  ctx.strokeStyle = border;
  ctx.lineWidth = 16;
  ctx.strokeRect(10, 10, 236, 364);

  if (isFront) {
    const isJoker = value === 'JOKER' || value === '-';
    const label = isJoker ? '-' : String(value);
    ctx.fillStyle = isJoker ? (isBlack ? '#fbbf24' : '#e11d48') : isBlack ? '#f8fafc' : '#0f172a';
    ctx.font = '900 184px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 128, 192);

    // 6과 9 혼동 방지 밑줄
    if (label === '6' || label === '9') {
      ctx.fillRect(72, 294, 112, 14);
    }
  } else {
    // 뒷면 문양
    ctx.strokeStyle = isBlack ? 'rgba(148,163,184,0.28)' : 'rgba(100,116,139,0.25)';
    ctx.lineWidth = 8;
    ctx.strokeRect(32, 32, 192, 320);

    ctx.fillStyle = isBlack ? 'rgba(148,163,184,0.35)' : 'rgba(100,116,139,0.28)';
    ctx.beginPath();
    ctx.arc(128, 192, 28, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  threeEnv.textureCache.set(key, tex);
  return tex;
}

/** 선택 가능한 타일 주위에 맥동하는 노란 발광 테두리 */
function attachGlowOutline(parentMesh, w, h, d) {
  const make = (color, opacity, scale, extra = {}) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, transparent: true, opacity, ...extra })
    );
    mesh.scale.set(...scale);
    mesh.visible = false;
    mesh.raycast = () => {};
    return mesh;
  };
  const inner = make(0xfacc15, 0.92, [1.11, 1.09, 1.16]);
  const outer = make(0xfef08a, 0.42, [1.2, 1.16, 1.28], { depthWrite: false });

  parentMesh.add(inner);
  parentMesh.add(outer);
  parentMesh.userData.glowOutline = {
    inner,
    outer,
    baseInnerScale: inner.scale.clone(),
    baseOuterScale: outer.scale.clone()
  };
}

/** @param {{color:string,value:number|string|null}} tile @param {boolean} showFront */
export function createTileMesh(tile, showFront) {
  const isBlack = tile.color === 'black';
  const sideMat = new THREE.MeshStandardMaterial({ color: isBlack ? 0x1e293b : 0xe2e8f0, roughness: 0.45 });
  const frontMat = new THREE.MeshStandardMaterial({
    map: getTileFaceTexture(tile.color, tile.value, showFront),
    roughness: 0.35
  });
  const backMat = new THREE.MeshStandardMaterial({
    map: getTileFaceTexture(tile.color, null, false),
    roughness: 0.45
  });

  const mesh = new THREE.Mesh(new THREE.BoxGeometry(TILE_W, TILE_H, TILE_D), [
    sideMat, sideMat, sideMat, sideMat, frontMat, backMat
  ]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  attachGlowOutline(mesh, TILE_W, TILE_H, TILE_D);
  return mesh;
}

export function updateTileMeshFace(mesh, tile, showFront) {
  if (!mesh || !Array.isArray(mesh.material)) return;
  mesh.material[4].map = getTileFaceTexture(tile.color, tile.value, showFront);
  mesh.material[4].needsUpdate = true;
}

/** 3D 닉네임 명패 (1024x256 캔버스, 8.2 x 1.98) */
export function createNameplateMesh(name, isCurrentTurn, eliminated, away = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, 1024, 256);
  const r = 110;
  ctx.beginPath();
  ctx.moveTo(r + 12, 16);
  ctx.lineTo(1012 - r, 16);
  ctx.quadraticCurveTo(1012, 16, 1012, 128);
  ctx.quadraticCurveTo(1012, 240, 1012 - r, 240);
  ctx.lineTo(r + 12, 240);
  ctx.quadraticCurveTo(12, 240, 12, 128);
  ctx.quadraticCurveTo(12, 16, r + 12, 16);
  ctx.closePath();

  ctx.fillStyle = eliminated ? '#475569' : isCurrentTurn ? '#eab308' : '#1e293b';
  ctx.fill();

  ctx.lineWidth = 10;
  ctx.strokeStyle = isCurrentTurn ? '#fef08a' : '#64748b';
  ctx.stroke();

  let label = eliminated ? `✕ ${name}` : isCurrentTurn ? `▶ ${name}` : name;
  if (away) label += ' (끊김)';
  let fontSize = 92;
  if (label.length > 7) fontSize = 74;
  if (label.length > 10) fontSize = 60;
  if (label.length > 13) fontSize = 48;

  ctx.font = `900 ${fontSize}px "Noto Sans KR", sans-serif`;
  ctx.fillStyle = isCurrentTurn && !eliminated ? '#0f172a' : '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 512, 132);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(8.2, 1.98), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
}
