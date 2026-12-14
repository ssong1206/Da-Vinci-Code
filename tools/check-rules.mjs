/**
 * Firebase 보안 규칙 실제 검증 (네트워크 필요, 배포된 규칙을 시험한다).
 *   node tools/check-rules.mjs
 * 익명 사용자 3명(호스트 H, 학생 S, 타인 X)을 만들어 "되어야 할 것"과 "막혀야 할 것"을 확인한다.
 */
import { firebaseConfig as cfg } from '../src/client/net/firebase/config.js';

const code = `RULE${Math.floor(Math.random() * 9000 + 1000)}`;
const results = [];
const check = (name, ok) => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
};

async function newUser() {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${cfg.apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true })
  });
  const j = await r.json();
  if (!j.idToken) throw new Error(`익명 로그인 실패: ${JSON.stringify(j.error)}`);
  return { uid: j.localId, token: j.idToken };
}

/** @returns {Promise<{ok:boolean, status:number, body:any}>} */
async function db(user, method, path, body) {
  const res = await fetch(`${cfg.databaseURL}/${path}.json?auth=${user.token}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let parsed = null;
  try {
    parsed = await res.json();
  } catch {
    /* 본문 없음 */
  }
  return { ok: res.ok, status: res.status, body: parsed };
}

const [H, S, X] = await Promise.all([newUser(), newUser(), newUser()]);

try {
  const create = await db(H, 'PUT', `roomsPub/${code}`, { meta: { hostUid: H.uid, name: 't', maxPlayers: 2, hostBeat: Date.now() }, lobby: { started: false } });
  check('호스트는 방을 만들 수 있다', create.ok);

  const hijack = await db(X, 'PUT', `roomsPub/${code}/meta/hostUid`, X.uid);
  check('타인은 방의 호스트를 가로챌 수 없다', !hijack.ok);

  const fake = await db(X, 'PUT', `roomsPub/${code2()}`, { meta: { hostUid: H.uid } });
  check('타인 명의(남의 uid)로 방을 만들 수 없다', !fake.ok);

  const join = await db(S, 'PUT', `roomsPub/${code}/members/${S.uid}`, { name: '민수', joinedAt: Date.now(), online: true });
  check('학생은 자기 칸에 입장 정보를 쓸 수 있다', join.ok);

  const joinOther = await db(X, 'PUT', `roomsPub/${code}/members/${S.uid}`, { name: '가짜', joinedAt: 1, online: true });
  check('남의 입장 칸은 덮어쓸 수 없다', !joinOther.ok);

  const longName = await db(X, 'PUT', `roomsPub/${code}/members/${X.uid}`, { name: 'x'.repeat(50), joinedAt: 1, online: true });
  check('이름이 너무 길면 거부된다', !longName.ok);

  const lobby = await db(S, 'PUT', `roomsPub/${code}/lobby`, { started: true });
  check('학생은 대기실 정보를 바꿀 수 없다 (호스트만)', !lobby.ok);

  const putView = await db(H, 'PUT', `views/${code}/${S.uid}`, { seq: 1, data: '{"secret":"S의 패"}' });
  check('호스트는 학생별 시야를 쓸 수 있다', putView.ok);

  const readOwn = await db(S, 'GET', `views/${code}/${S.uid}`);
  check('학생은 자기 시야를 읽을 수 있다', readOwn.ok && readOwn.body?.seq === 1);

  const readOther = await db(X, 'GET', `views/${code}/${S.uid}`);
  check('다른 사람은 남의 시야를 읽을 수 없다', !readOther.ok);

  const readAllViews = await db(X, 'GET', `views/${code}`);
  check('방의 시야 전체를 한꺼번에 읽을 수도 없다', !readAllViews.ok);

  const writeView = await db(S, 'PUT', `views/${code}/${S.uid}`, { seq: 2, data: '{"cheat":true}' });
  check('학생은 자기 시야를 조작할 수 없다 (호스트만 씀)', !writeView.ok);

  const act = await db(S, 'POST', `actions/${code}`, { uid: S.uid, kind: 'act', action: { type: 'rollDice' } });
  check('학생은 자기 uid로 행동 요청을 올릴 수 있다', act.ok);

  const spoof = await db(X, 'POST', `actions/${code}`, { uid: S.uid, kind: 'act', action: { type: 'rollDice' } });
  check('남의 uid로 행동 요청을 위조할 수 없다', !spoof.ok);

  const readActions = await db(S, 'GET', `actions/${code}`);
  check('학생은 행동 요청 목록을 읽을 수 없다 (호스트만)', !readActions.ok);

  const hostReads = await db(H, 'GET', `actions/${code}`);
  check('호스트는 행동 요청을 읽을 수 있다', hostReads.ok);

  const noRoomAct = await db(X, 'POST', `actions/NOROOM1`, { uid: X.uid, kind: 'act' });
  check('없는 방에는 행동 요청을 올릴 수 없다', !noRoomAct.ok);

  const rootRead = await db(X, 'GET', '');
  check('데이터베이스 루트는 읽을 수 없다', !rootRead.ok);
} finally {
  await db(H, 'DELETE', `views/${code}`);
  await db(H, 'DELETE', `actions/${code}`);
  await db(H, 'DELETE', `roomsPub/${code}`);
}

function code2() {
  return `${code}X`;
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);
