/**
 * 시야(view)를 Firebase에 저장할 문자열로 바꾸고 되돌린다.
 *
 * Firebase Realtime Database는 null 값과 빈 배열을 저장하지 않고 버린다.
 * 날것으로 저장하면 숨은 타일의 `value: null`이 사라져 `undefined`가 되고, 빈 손패는 `hand` 자체가 없어진다.
 * JSON 문자열 한 덩어리로 저장하면 읽을 때 쓴 값 그대로 돌아온다.
 */
export const encodeState = (state) => JSON.stringify(state);

export function decodeState(text) {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}
