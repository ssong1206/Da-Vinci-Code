/**
 * 동물 캐릭터를 화면에 보여 줄지. false 면 선택 화면·좌석 캐릭터·대기실 그림이 모두 사라져
 * 캐릭터가 없던 버전과 같게 보인다 (그림 파일과 코드는 그대로 남아 있고, true 로 바꾸면 다시 나온다).
 * 배경(술집 그림, 초록 테이블)은 이 값과 상관없이 유지된다.
 */
export const CHARACTERS_ENABLED = false;

/**
 * 동물 캐릭터 목록. 화면 연출용이라 게임 규칙에는 영향을 주지 않는다.
 *
 * `ready`: 그림(assets/characters/<id>/*.webp)이 준비되었는가.
 *   준비되지 않은 캐릭터는 선택 화면에 "준비 중"으로 보이고, 봇도 고르지 않는다.
 *   새 동물 그림을 넣으면 해당 항목의 ready를 true로 바꾼다.
 * `side`: 옆모습 포즈(side-idle.webp 등, SIDE_POSES)가 있는가. 있으면 왼쪽·오른쪽 자리에서 옆모습으로 앉는다.
 *   없으면 정면 포즈를 그대로 쓴다.
 */
export const CHARACTERS = [
  { id: 'bulldog', name: '불독', ready: true, side: false },
  { id: 'sloth', name: '나무늘보', ready: true, side: false },
  { id: 'goat', name: '염소', ready: true, side: false },
  { id: 'monkey', name: '원숭이', ready: false, side: false },
  { id: 'doberman', name: '도베르만', ready: true, side: false },
  { id: 'raccoon', name: '너구리', ready: false, side: false }
];

/** 캐릭터가 가질 수 있는 포즈 (파일 이름 = 포즈 이름) */
export const POSES = ['idle', 'thinking', 'cheer', 'shocked', 'defeated', 'reach', 'grip', 'point'];

/** 옆모습으로 따로 그린 몸 포즈 (앞발 포즈는 정면과 같은 것을 쓴다). 파일 이름은 `side-<포즈>` */
export const SIDE_POSES = ['idle', 'thinking', 'cheer', 'shocked', 'defeated'];

const BY_ID = new Map(CHARACTERS.map((c) => [c.id, c]));

export const getCharacter = (id) => BY_ID.get(id) || null;

/** 알려진 캐릭터 id만 통과시킨다. 아니면 null (네트워크에서 온 값을 믿지 않는다) */
export function cleanAvatar(value) {
  return typeof value === 'string' && BY_ID.has(value) ? value : null;
}

/** 그림이 준비된 캐릭터 id 목록 */
export const readyAvatars = () => CHARACTERS.filter((c) => c.ready).map((c) => c.id);

/**
 * 좌석별 최종 캐릭터를 정한다.
 * - 사람이 고른 캐릭터(준비된 것)는 그대로 쓴다. 고르지 않았거나 준비되지 않은 것이면 빈 자리를 채운다.
 * - 봇과 미선택자는 아직 아무도 쓰지 않은 준비된 캐릭터를 목록 순서대로 가져가고,
 *   모두 쓰였으면 다시 처음부터 돌려 쓴다. (무작위가 아니라서 테스트가 늘 같은 결과를 낸다.)
 * @param {(string|null|undefined)[]} wanted 좌석 순서대로의 희망 캐릭터 (봇은 null)
 * @returns {(string|null)[]} 준비된 캐릭터가 하나도 없으면 전부 null
 */
export function assignAvatars(wanted) {
  const ready = readyAvatars();
  if (ready.length === 0) return wanted.map(() => null);
  const result = wanted.map((w) => (ready.includes(w) ? w : null));
  const used = new Set(result.filter(Boolean));
  let cursor = 0;
  return result.map((r) => {
    if (r) return r;
    const free = ready.find((id) => !used.has(id));
    const pick = free ?? ready[cursor++ % ready.length];
    used.add(pick);
    return pick;
  });
}
