/**
 * 어떤 온라인 방식을 쓸지 정한다.
 *  - 'server'  : npm start 로 띄운 Node 서버가 있을 때 (WebSocket)
 *  - 'firebase': 서버 없이 정적 호스팅(GitHub Pages 등)일 때 (Firebase)
 * 주소에 ?backend=server 또는 ?backend=firebase 를 붙이면 강제로 고를 수 있다.
 */
let cached = null;

export function detectBackend() {
  cached ||= (async () => {
    const forced = new URLSearchParams(location.search).get('backend');
    if (forced === 'server' || forced === 'firebase') return forced;
    try {
      const res = await fetch('./api/info', { cache: 'no-store' });
      const isJson = (res.headers.get('content-type') || '').includes('json');
      return res.ok && isJson ? 'server' : 'firebase';
    } catch {
      return 'firebase';
    }
  })();
  return cached;
}
