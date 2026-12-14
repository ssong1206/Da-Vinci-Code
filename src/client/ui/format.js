export const colorName = (color) => (color === 'black' ? '검정' : '흰색');
export const valueLabel = (value) => (value === 'JOKER' ? '조커(-)' : String(value));
export const formatTile = (tile) => `${colorName(tile.color)} ${valueLabel(tile.value)}`;

/** 타일 모양의 작은 뱃지 (모달에서 내 패를 보여 줄 때) */
export function createTileBadgeEl(tile) {
  const el = document.createElement('div');
  const isBlack = tile.color === 'black';
  el.className = isBlack
    ? 'w-12 h-16 rounded-xl bg-slate-800 text-white border-2 border-slate-500 flex items-center justify-center text-xl font-black shadow'
    : 'w-12 h-16 rounded-xl bg-slate-100 text-slate-900 border-2 border-slate-400 flex items-center justify-center text-xl font-black shadow';
  if (tile.revealed) el.classList.add('opacity-60');
  el.textContent = tile.value === 'JOKER' ? '-' : tile.value === null ? '?' : String(tile.value);
  return el;
}
