/**
 * 시드 기반 난수 생성기 (mulberry32).
 * 같은 시드면 같은 결과가 나오므로 테스트와 리플레이가 가능하다.
 * @param {number} [seed] 32비트 정수 시드. 생략하면 현재 시각 기반.
 */
export function createRng(seed = (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0) {
  let a = seed >>> 0;

  function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** 0 이상 n 미만의 정수 */
  function int(n) {
    return Math.floor(next() * n);
  }

  /** 배열에서 하나 선택 */
  function pick(arr) {
    return arr[int(arr.length)];
  }

  /** 제자리 Fisher–Yates 셔플 후 같은 배열 반환 */
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = int(i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  return { seed: a, next, int, pick, shuffle };
}
