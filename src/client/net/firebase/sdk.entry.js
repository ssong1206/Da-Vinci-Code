/**
 * Firebase SDK 묶음의 입구. `npm run build:firebase`가 esbuild로 dist/firebase.js 하나로 묶는다.
 * (CDN 없이 로컬 파일만 쓰기 위해 필요한 함수만 골라 내보낸다.)
 */
export { initializeApp } from 'firebase/app';
export { getAuth, signInAnonymously } from 'firebase/auth';
export {
  getDatabase,
  ref,
  get,
  set,
  update,
  remove,
  push,
  onValue,
  onChildAdded,
  onDisconnect,
  serverTimestamp,
  query,
  orderByChild,
  equalTo
} from 'firebase/database';
export { toDataURL as qrDataUrl } from 'qrcode';
