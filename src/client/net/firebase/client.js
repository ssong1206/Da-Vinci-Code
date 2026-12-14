/**
 * Firebase 연결 (지연 로드). 처음 필요할 때 한 번만 SDK를 불러오고 익명 로그인한다.
 * 익명 로그인한 uid가 "이 브라우저의 신원"이며, 보안 규칙이 이 uid로 읽기/쓰기를 막는다.
 */
import { firebaseConfig } from './config.js';

let pending = null;

/** @returns {Promise<{sdk:object, db:object, uid:string, now:()=>number}>} */
export function loadFirebase() {
  pending ||= (async () => {
    const sdk = await import(new URL('../../../../dist/firebase.js', import.meta.url).href);
    const app = sdk.initializeApp(firebaseConfig);
    const auth = sdk.getAuth(app);
    await auth.authStateReady();
    const user = auth.currentUser || (await sdk.signInAnonymously(auth)).user;
    const db = sdk.getDatabase(app);

    // 서버 시계와의 차이 (선생님 화면이 살아 있는지 판단할 때 쓴다)
    let offset = 0;
    sdk.onValue(sdk.ref(db, '.info/serverTimeOffset'), (s) => {
      offset = Number(s.val()) || 0;
    });

    return { sdk, db, uid: user.uid, now: () => Date.now() + offset };
  })().catch((err) => {
    pending = null; // 다음에 다시 시도할 수 있게
    throw err;
  });
  return pending;
}

/** 사용자에게 보여 줄 오류 문구 */
export function friendlyError(err) {
  const code = String(err?.code || '');
  if (code.includes('operation-not-allowed') || code.includes('admin-restricted-operation') || code.includes('configuration-not-found')) {
    return 'Firebase 익명 로그인이 꺼져 있습니다. 콘솔 → Authentication → 로그인 방법에서 "익명"을 켜 주세요.';
  }
  if (code.includes('network')) return '네트워크에 연결할 수 없습니다.';
  if (code.includes('permission') || /permission_denied/i.test(String(err?.message))) return '권한이 없습니다. (보안 규칙)';
  return `Firebase 연결 실패: ${err?.message || err}`;
}

/** JSON으로 왕복시켜 undefined를 제거한다 (Firebase는 undefined를 저장하지 못한다) */
export const plain = (value) => JSON.parse(JSON.stringify(value));
