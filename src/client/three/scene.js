import { threeEnv } from './env.js';
import { buildTableMesh } from './table.js';
import { animate } from './animate.js';
import { onCanvasPointerDown, onCanvasPointerMove } from './input.js';
import { updateFrameDecideButtons } from './decideButtons.js';
import { $ } from '../dom.js';

function updateCameraFraming() {
  if (!threeEnv.camera) return;
  const aspect = window.innerWidth / window.innerHeight;
  threeEnv.camera.aspect = aspect;
  if (aspect < 1.15) {
    // 좁은 화면/세로 비율 보정
    threeEnv.camera.fov = 52;
    threeEnv.camera.position.set(0, 23.0, 24.5);
  } else {
    // 태블릿 가로 화면 최적화 (하단 원목 틀 위 닉네임 명패까지 온전히 표시)
    threeEnv.camera.fov = 45;
    threeEnv.camera.position.set(0, 19.8, 21.8);
  }
  threeEnv.camera.lookAt(0, 0, 1.0);
  threeEnv.camera.updateProjectionMatrix();
}

function onWindowResize() {
  if (!threeEnv.ready) return;
  updateCameraFraming();
  threeEnv.renderer.setSize(window.innerWidth, window.innerHeight);
  updateFrameDecideButtons();
}

/** Three.js 장면 초기화. 실패하면 false (UI는 계속 동작하지만 보드는 보이지 않는다) */
export function initThree() {
  if (typeof THREE === 'undefined') {
    console.warn('Three.js 를 불러오지 못했습니다. /vendor/three.min.js 를 확인하세요.');
    return false;
  }
  try {
    const container = $('canvas-container');
    threeEnv.scene = new THREE.Scene();
    threeEnv.scene.background = new THREE.Color('#1e293b');

    threeEnv.camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 120);
    updateCameraFraming();

    threeEnv.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    threeEnv.renderer.setSize(window.innerWidth, window.innerHeight);
    threeEnv.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    threeEnv.renderer.shadowMap.enabled = true;
    threeEnv.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    threeEnv.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    threeEnv.renderer.toneMappingExposure = 1.0;

    container.innerHTML = '';
    container.appendChild(threeEnv.renderer.domElement);

    // 균형 잡힌 3점 조명 (과노출 방지)
    threeEnv.scene.add(new THREE.HemisphereLight(0xf0f9ff, 0x334155, 0.72));

    const keyLight = new THREE.DirectionalLight(0xfffbeb, 0.68);
    keyLight.position.set(10, 24, 14);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 4;
    keyLight.shadow.camera.far = 55;
    const d = 18;
    Object.assign(keyLight.shadow.camera, { left: -d, right: d, top: d, bottom: -d });
    keyLight.shadow.bias = -0.0005;
    threeEnv.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xbae6fd, 0.22);
    fillLight.position.set(-14, 12, -10);
    threeEnv.scene.add(fillLight);

    threeEnv.tableGroup = new THREE.Group();
    threeEnv.deckGroup = new THREE.Group();
    threeEnv.handsGroup = new THREE.Group();
    threeEnv.nameplatesGroup = new THREE.Group();
    threeEnv.diceGroup = new THREE.Group();
    threeEnv.scene.add(threeEnv.tableGroup, threeEnv.deckGroup, threeEnv.handsGroup, threeEnv.nameplatesGroup, threeEnv.diceGroup);

    buildTableMesh();

    threeEnv.raycaster = new THREE.Raycaster();
    threeEnv.pointer = new THREE.Vector2();
    threeEnv.clock = new THREE.Clock();
    threeEnv.ready = true;

    window.addEventListener('resize', onWindowResize);
    threeEnv.renderer.domElement.addEventListener('pointerdown', onCanvasPointerDown);
    threeEnv.renderer.domElement.addEventListener('pointermove', onCanvasPointerMove);

    animate();
    return true;
  } catch (err) {
    console.error('Three.js 초기화 오류:', err);
    return false;
  }
}
