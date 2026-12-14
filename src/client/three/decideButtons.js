import { $ } from '../dom.js';
import { session } from '../session.js';
import { isMyTurn } from '../selectors.js';
import { threeEnv } from './env.js';

/**
 * 하단 원목 틀의 내 닉네임 명패 양옆에 [계속 추리하기] / [턴 마치기] 버튼을 붙인다.
 * 3D 앵커를 화면 좌표로 투영해 매 프레임 위치와 크기를 맞춘다.
 */
export function updateFrameDecideButtons() {
  const container = $('decide-controls');
  const btnLeft = $('btn-continue-guess');
  const btnRight = $('btn-stop-turn');
  if (!container || !btnLeft || !btnRight) return;

  const v = session.view;
  const shouldShow =
    Boolean(v) &&
    session.screen === 'game' &&
    v.phase === 'DECIDE' &&
    isMyTurn(v) &&
    !session.paused &&
    !session.decideDismissed;
  container.classList.toggle('hidden', !shouldShow);
  if (!shouldShow || !threeEnv.ready || !threeEnv.camera) return;

  const w = window.innerWidth;
  const h = window.innerHeight;
  const nameplateZ = 10.15;
  const nameplateY = 0.56;
  const nameplateH = 1.98;

  const project = (x, y, z) => {
    const p = new THREE.Vector3(x, y, z).project(threeEnv.camera);
    return { x: (p.x * 0.5 + 0.5) * w, y: (-p.y * 0.5 + 0.5) * h };
  };

  const leftAnchor = project(-7.8, nameplateY, nameplateZ);
  const rightAnchor = project(7.8, nameplateY, nameplateZ);
  const topEdge = project(0, nameplateY, nameplateZ - nameplateH / 2);
  const bottomEdge = project(0, nameplateY, nameplateZ + nameplateH / 2);
  const innerEdge = project(5.0, nameplateY, nameplateZ);
  const outerEdge = project(10.6, nameplateY, nameplateZ);

  const height = Math.max(36, Math.min(72, Math.abs(bottomEdge.y - topEdge.y)));
  const width = Math.max(108, Math.min(220, Math.abs(outerEdge.x - innerEdge.x)));
  const fontSize = Math.max(12, Math.min(20, Math.round(height * 0.34)));

  [[btnLeft, leftAnchor], [btnRight, rightAnchor]].forEach(([btn, a]) => {
    btn.style.left = `${a.x}px`;
    btn.style.top = `${a.y}px`;
    btn.style.width = `${width}px`;
    btn.style.height = `${height}px`;
    btn.style.fontSize = `${fontSize}px`;
  });
}
