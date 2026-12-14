import { threeEnv } from './env.js';
import { updateTileMeshFace } from './tiles.js';
import { slideTo } from './sync.js';
import { updateFrameDecideButtons } from './decideButtons.js';
import { session } from '../session.js';
import { canInteract } from '../selectors.js';

/** 지금 눌러서 행동할 수 있는 대상(덱/상대 타일/내 타일)인가 — 발광 표시 기준 */
function isValidTarget(mesh, view) {
  const ud = mesh.userData;
  if (!ud) return false;

  if (view.phase === 'DRAW') return ud.type === 'DECK' && view.deckCounts[ud.color] > 0;

  if (view.phase === 'GUESS' || view.phase === 'DECIDE') {
    if (ud.type !== 'HAND_TILE' || ud.seat === view.mySeat) return false;
    const p = view.players[ud.seat];
    const t = p && p.hand[ud.tileIdx];
    return Boolean(p && !p.eliminated && t && !t.revealed);
  }

  if (view.phase === 'PENALTY_REVEAL') {
    if (ud.type !== 'HAND_TILE' || ud.seat !== view.mySeat) return false;
    const t = view.players[view.mySeat].hand[ud.tileIdx];
    return Boolean(t && !t.revealed);
  }
  return false;
}

function updateTargetGlowOutlines(elapsed) {
  const view = session.view;
  const interactive = Boolean(view) && canInteract(); // 프레임당 한 번만 계산
  const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5.0);
  let cursorPointer = false;

  threeEnv.interactiveMeshes.forEach((mesh) => {
    const glow = mesh.userData && mesh.userData.glowOutline;
    if (!glow) return;

    if (!interactive || !isValidTarget(mesh, view)) {
      glow.inner.visible = false;
      glow.outer.visible = false;
      return;
    }

    const hovered = threeEnv.hoveredMesh === mesh;
    if (hovered) cursorPointer = true;

    glow.inner.visible = true;
    glow.outer.visible = true;
    const boost = hovered ? 1.045 : 1.0 + pulse * 0.028;
    glow.inner.scale.copy(glow.baseInnerScale).multiplyScalar(boost);
    glow.outer.scale.copy(glow.baseOuterScale).multiplyScalar(boost + 0.015);
    glow.inner.material.opacity = hovered ? 1.0 : 0.68 + pulse * 0.3;
    glow.outer.material.opacity = hovered ? 0.68 : 0.24 + pulse * 0.28;
  });

  if (threeEnv.renderer) threeEnv.renderer.domElement.style.cursor = cursorPointer ? 'pointer' : 'default';
}

/** 애니메이션이 끝났을 때: 대기 중이던 목표 위치가 있으면 이어서 이동 */
function settle(entry) {
  entry.mode = 'IDLE';
  if (entry.retarget) {
    const r = entry.retarget;
    slideTo(entry, { pos: r.pos, rot: r.rot }, r.flash);
  }
}

export function animate() {
  requestAnimationFrame(animate);
  if (!threeEnv.ready) return;

  const dt = Math.min(threeEnv.clock.getDelta(), 0.05);
  const elapsed = threeEnv.clock.getElapsedTime();
  const selectedUid = session.selectedUid;

  for (const entry of threeEnv.tileMeshesMap.values()) {
    const mesh = entry.mesh;
    if (entry.mode === 'DRAW_ARC') {
      entry.progress = Math.min(1, entry.progress + dt / entry.duration);
      const t = entry.progress;
      const ease = 1 - Math.pow(1 - t, 3);
      mesh.position.lerpVectors(entry.startPos, entry.targetPos, ease);
      mesh.position.y += Math.sin(t * Math.PI) * 3.8;

      if (t >= 1) {
        // 도착 시 세워지며, 값을 아는 타일(내 타일)이면 앞면을 보여 준다
        entry.startPos.copy(entry.targetPos);
        entry.startRot.copy(mesh.rotation);
        entry.mode = 'DRAW_STAND';
        entry.progress = 0;
        entry.duration = 0.25;
        if (entry.tileRef && entry.tileRef.value !== null) updateTileMeshFace(mesh, entry.tileRef, true);
      }
    } else if (entry.mode === 'DRAW_STAND') {
      entry.progress = Math.min(1, entry.progress + dt / entry.duration);
      const ease = 1 - Math.pow(1 - entry.progress, 3);
      mesh.rotation.x = THREE.MathUtils.lerp(entry.startRot.x, entry.targetRot.x, ease);
      mesh.rotation.y = THREE.MathUtils.lerp(entry.startRot.y, entry.targetRot.y, ease);
      if (entry.progress >= 1) {
        mesh.rotation.copy(entry.targetRot);
        const cb = entry.onComplete;
        entry.onComplete = null;
        settle(entry);
        if (cb) cb();
      }
    } else if (entry.mode === 'SLIDE') {
      entry.progress = Math.min(1, entry.progress + dt / entry.duration);
      const ease = 1 - Math.pow(1 - entry.progress, 3);
      mesh.position.lerpVectors(entry.startPos, entry.targetPos, ease);
      mesh.rotation.x = THREE.MathUtils.lerp(entry.startRot.x, entry.targetRot.x, ease);
      mesh.rotation.y = THREE.MathUtils.lerp(entry.startRot.y, entry.targetRot.y, ease);
      if (entry.progress >= 1) {
        mesh.position.copy(entry.targetPos);
        mesh.rotation.copy(entry.targetRot);
        settle(entry);
      }
    } else {
      // IDLE: 추리하려고 고른 타일은 살짝 띄운다
      const ud = mesh.userData;
      const isSelected = selectedUid && ud && ud.uid === selectedUid;
      const targetLift = isSelected ? 0.55 : 0;
      entry.lift += (targetLift - entry.lift) * Math.min(1, dt * 12);
      mesh.position.y = entry.targetPos.y + entry.lift;
    }

    // 공개 시 금빛 발광 페이드
    if (entry.revealFlash > 0) {
      entry.revealFlash = Math.max(0, entry.revealFlash - dt * 1.4);
      if (Array.isArray(mesh.material)) {
        mesh.material[4].emissive.setHex(0xf59e0b);
        mesh.material[4].emissiveIntensity = entry.revealFlash * 0.55;
      }
    }
  }

  // 3D 주사위
  threeEnv.diceMeshes.forEach((d) => {
    if (d.elapsed < d.duration) {
      d.elapsed = Math.min(d.duration, d.elapsed + dt);
      const p = d.elapsed / d.duration;
      d.mesh.position.y = d.targetPos.y + Math.abs(Math.sin(p * Math.PI * 2.5)) * (1 - p) * 2.6;
      if (p < 0.85) {
        d.mesh.rotation.x += dt * 16;
        d.mesh.rotation.y += dt * 13;
      } else {
        d.mesh.rotation.copy(d.targetRot);
      }
    }
  });

  updateTargetGlowOutlines(elapsed);
  updateFrameDecideButtons();
  threeEnv.renderer.render(threeEnv.scene, threeEnv.camera);
}
