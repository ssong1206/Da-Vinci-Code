# 다빈치코드 3D

브라우저에서 즐기는 3D 다빈치코드. 싱글(AI 대전)과, 교사가 만든 모둠 방에서 하는 온라인 대전을 지원합니다.

## 실행

```bash
npm install        # 최초 1회 (Tailwind CSS 빌드까지 자동)
npm start          # http://localhost:3000
```

서버를 켜면 터미널에 **교사 PIN**과 같은 와이파이의 접속 주소가 출력됩니다.

| 환경 변수 | 기본값 | 설명 |
|---|---|---|
| `PORT` | `3000` | 포트 |
| `HOST` | `0.0.0.0` | 바인드 주소 (같은 와이파이의 기기가 접속하려면 그대로) |
| `TEACHER_PIN` | 실행마다 임의 6자리 | 교사 대시보드 PIN |

> `index.html`을 더블클릭(`file://`)으로 여는 방식은 더 이상 지원하지 않습니다 (ES 모듈을 쓰기 때문). 항상 `npm start`로 여세요.

## 수업에서 쓰는 순서

1. `npm start` 후 터미널의 PIN 확인
2. 브라우저에서 **교사 대시보드** → PIN 입력 → 모둠 방 생성
3. **QR 보기**를 화면에 띄우면 학생이 스캔해 입장 (방 코드 직접 입력도 가능)
4. 방장(먼저 들어온 학생)이 **게임 시작**
5. 교사는 방별/전체 일시정지, 공지 발송 가능

연결이 끊긴 학생은 자동으로 재접속하며, 끊긴 동안은 AI 봇이 대신 둡니다.

## 구조

```
index.html              화면 마크업
src/shared/             서버와 브라우저가 같이 쓰는 순수 로직 (DOM 없음)
  engine.js             규칙 엔진 · 상태 전이 · 플레이어별 시야(makeView)
  ai.js, driver.js      봇 판단 · 봇/일시정지 타이머
  rng.js                시드 가능한 난수 (테스트·재현용)
  characters.js         동물 캐릭터 목록 · 좌석 배정 (그림이 준비된 것만)
src/client/             브라우저 코드
  three/                3D 장면 (테이블, 타일, 주사위, 입력)
  ui/                   HUD, 모달, 로비, 대기실, 교사 대시보드
  game/presenter.js     시야 → 화면 반영
  game/seatActors.js    좌석 동물 캐릭터 연출 (표정 전환, 앞발로 뽑기·놓기·가리키기)
  net/                  localController(싱글) / onlineController(WebSocket)
server/                 Node 서버 (HTTP + WebSocket, 방 관리, 교사 제어)
assets/characters/      화면에 쓰는 캐릭터 그림 (동물별 8포즈 WebP, 배경 투명)
assets/background/      술집 배경
assets/source/          생성한 원본 시트 (서버·사이트에는 올라가지 않음)
tests/                  단위·통합 테스트
tools/e2e.mjs           실제 Chrome으로 하는 종단 검증
tools/assets/           원본 시트 → 캐릭터 그림 자르기·배경 지우기
```

핵심 원칙: **규칙 판정은 서버(또는 싱글의 로컬 엔진)에서만** 합니다. 온라인 클라이언트는 자기 좌석의 시야만 받으므로 상대의 숨은 숫자는 네트워크로 전달되지 않습니다.

## 서버 없이 쓰기: GitHub Pages + Firebase

`npm start` 서버가 없어도, 정적 사이트(GitHub Pages)와 Firebase만으로 온라인 플레이가 됩니다.
페이지가 서버 없는 곳에서 열리면 자동으로 Firebase 방식으로 동작합니다 (`?backend=firebase|server`로 강제 가능).

- **싱글(AI 대전)**: 서버가 필요 없습니다.
- **온라인(모둠 방)**: **방을 만든 교사의 브라우저 탭이 호스트**가 되어 규칙 엔진을 돌립니다.
  학생은 행동 요청만 올리고, 자기 좌석의 시야만 받습니다. 보안 규칙이 남의 시야를 읽지 못하게 막으므로
  학생이 개발자 도구를 열어도 상대의 숨은 숫자는 볼 수 없습니다.
- **주의**: 학생이 플레이하는 동안 교사 탭을 닫거나 새로 고침하면 방이 닫힙니다.
  교사(호스트)는 전체 상태를 가지므로 교사를 신뢰하는 구조입니다. 방은 만든 사람의 익명 계정만 관리할 수 있습니다.
- **교사 PIN (터미널 없이 설정)**: Firebase 콘솔 → Realtime Database → 데이터 탭에서 `config` 아래에
  `teacherPin` 키를 만들고 값에 PIN(8자 이상 권장)을 직접 입력합니다.
  교사 대시보드에서 그 PIN을 입력해야 방을 만들 수 있고, 한 번 인증한 브라우저는 다시 묻지 않습니다.
  PIN을 바꾸면 이전 인증은 자동으로 무효가 됩니다. PIN을 비워 두면 아무도 방을 만들 수 없습니다.
  PIN 비교는 Firebase 보안 규칙(서버)에서 일어나고 `config`는 누구도 읽을 수 없습니다. 틀린 횟수 제한은 없으니 긴 PIN을 쓰세요.
- 같은 브라우저의 탭들은 같은 사람(같은 익명 계정)으로 취급됩니다. 학생마다 자기 기기로 접속하세요.

```bash
npm run build && npm run build:site     # site/ 폴더 생성 (정적 호스팅용)
firebase deploy --only database,auth    # 보안 규칙과 익명 로그인 설정 배포
node tools/check-rules.mjs              # 배포된 보안 규칙 검증 (네트워크 필요)
E2E_BACKEND=firebase npm run e2e        # 실제 Firebase로 종단 검증 (site/ 필요)
```

`main`에 푸시하면 `.github/workflows/pages.yml`이 테스트 후 자동으로 배포합니다
(저장소 Settings → Pages → Source를 **GitHub Actions**로 설정해야 합니다).
Firebase 웹 설정(`src/client/net/firebase/config.js`)은 공개되어도 되는 값입니다.

## 동물 캐릭터

> **현재는 꺼져 있습니다.** `src/shared/characters.js` 의 `CHARACTERS_ENABLED` 를 `true` 로 바꾸면 동물 선택·좌석 캐릭터·대기실 그림이 다시 나옵니다.
> 꺼져 있어도 그림 파일(`assets/characters`)과 코드는 그대로 남아 있고, 술집 배경과 초록 테이블은 그대로 유지됩니다.

게임 시작 전에 동물을 고르고(로비·대기실), 게임에서는 각 자리에 그 동물이 앉아 표정과 앞발로 연출합니다.
캐릭터는 화면 연출일 뿐 규칙에는 영향이 없습니다. 고르지 않은 자리와 봇은 아직 안 쓰인 동물이 자동 배정됩니다.

새 동물을 추가하는 순서 (예: `sloth`)

1. 캐릭터 시트와 포즈 시트(마젠타 `#FF00FF` 배경)를 원본 그대로 `assets/source/sloth/` 에 둡니다.
2. 포즈 시트를 자릅니다. 컷 순서는 읽는 순서(위→아래, 왼→오른)이고 이름은 아래와 같습니다.
   ```bash
   node tools/assets/slice-sheet.mjs assets/source/sloth/pose-sheet.webp assets/characters/sloth \
     --names idle,thinking,cheer,shocked,defeated,reach,grip,point \
     --ignore 1850,990,150,135 --preview production/qa/evidence/asset-sloth-poses.png
   ```
   `--ignore` 는 이미지 생성 도구의 워터마크 위치입니다. 컷 수가 다르면 스크립트가 알려 줍니다.
3. 미리보기 이미지를 눈으로 확인한 뒤 `src/shared/characters.js` 에서 해당 동물의 `ready` 를 `true` 로 바꿉니다.

옆자리(왼쪽·오른쪽)에 앉을 때 옆모습으로 보이게 하려면 `side-idle`, `side-thinking`, `side-cheer`, `side-shocked`, `side-defeated`
(화면 왼쪽을 보는 옆모습) 5장을 같은 폴더에 넣고 `characters.js` 의 해당 동물 `side` 를 `true` 로 바꿉니다.
앞발 포즈(reach·grip·point)는 정면 것을 그대로 씁니다. 옆모습 그림이 없으면 정면 그림을 씁니다.

배경 그림의 워터마크는 `node tools/assets/clean-background.mjs <입력> <출력>` 으로 지웁니다.

## 테스트

```bash
npm test      # 단위 + 서버 통합
npm run e2e   # 브라우저 종단 검증 (Chrome 필요) — 스크린샷은 production/qa/evidence/
```

`CHROME_PATH`로 Chrome 위치를 바꿀 수 있습니다 (기본: macOS 설치 경로).

## 룰

공식 룰을 따릅니다. 시작할 때 각자 검정/흰색을 몇 장 받을지 **직접 고르고**, 오답으로 공개된 조커는 **주인이 위치를 정합니다**.
