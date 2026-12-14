/** 작은 DOM 도우미 모음 */

export const $ = (id) => document.getElementById(id);

export const show = (id) => $(id)?.classList.remove('hidden');
export const hide = (id) => $(id)?.classList.add('hidden');
export const toggle = (id, visible) => $(id)?.classList.toggle('hidden', !visible);
export const isVisible = (id) => {
  const el = $(id);
  return Boolean(el) && !el.classList.contains('hidden');
};

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** innerHTML에 사용자 입력(이름 등)을 넣을 때 반드시 거친다 */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** 요소 생성: el('div', 'class names', '텍스트') */
export function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = text;
  return node;
}
