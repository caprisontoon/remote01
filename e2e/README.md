# E2E 테스트

실제로 앱을 띄워 사람이 누르듯이 눌러 보고 결과를 확인하는 테스트입니다.
단위 테스트(`npm test`, vitest)와 따로 돌아갑니다.

## 실행

```bash
npm run e2e            # 빌드(웹 + 설치형) 후 전체 실행
npm run e2e:run        # 빌드 없이 실행 (방금 빌드했다면 이쪽이 빠름)

node e2e/run.mjs desktop          # 설치형(Electron) 테스트만
node e2e/run.mjs web              # 웹 테스트만
node e2e/run.mjs notice popups    # 경로에 해당 글자가 들어간 테스트만
```

- 실행기(`e2e/run.mjs`)는 빌드를 하지 않습니다. 코드를 고쳤다면 `npm run e2e`로 다시 빌드하세요.
- 테스트는 하나씩 차례로 돌고, 끝에 요약이 나옵니다. `FAIL`이 하나라도 있거나 테스트가 도중에 멈추면 종료 코드가 1입니다.
- 전체 실행은 4~5분쯤 걸립니다 (설치형 테스트가 대부분).
- 스크린샷과 테스트별 앱 프로필은 `e2e/.out/<desktop|web>/<테스트 이름>/`에 남습니다 (git에는 올라가지 않음).
  테스트가 실패하면 같은 폴더의 `stderr.log`도 확인해 보세요.

## 필요한 것

- `npm install` (Electron과 `playwright-core`가 같이 설치됩니다)
- **리눅스에서 화면이 없을 때**(서버·CI): `xvfb`가 필요합니다. 실행기가 알아서 `xvfb-run -a`로 감쌉니다.
  ```bash
  sudo apt-get install -y xvfb
  ```
- **웹 테스트용 크로미움**: `playwright-core`는 브라우저를 받지 않습니다. 아래 중 하나면 됩니다.
  - 이미 Playwright 브라우저가 받아져 있음 (`PLAYWRIGHT_BROWSERS_PATH` 또는 `~/.cache/ms-playwright`)
  - `npx playwright-core install chromium` 으로 받기
  - `PLAYWRIGHT_CHROMIUM=/path/to/chrome` 으로 크롬·크로미움 실행 파일 지정
- 포트 **4555**(가짜 서버)와 **4173**(vite preview)이 비어 있어야 합니다.

## 무엇을 확인하나

### 설치형 (`e2e/desktop/`) — 가짜 투네이션 서버에 로그인해서 확인

| 테스트 | 확인 내용 |
|---|---|
| `main-flow` | 서버 로그인 화면 → 로그인 → 후원 목록 → 일시 정지·볼륨·실시간 후원·다시 재생·차단 요청 → 연동 기록 저장(hash·토큰 없음) → 서버가 끊으면(4001) 로그인 화면 |
| `block` | 차단 명령이 `block=1`로 한 번만 나감 |
| `app-name` | 좁은 창의 상단 줄에 앱 이름이 온전히 보이고, 글자를 키워 자리가 없으면 잘리지 않고 통째로 숨는지 |
| `notice` | 상단 공지 = 첫 공지, 알림 목록(제목·날짜), 읽음 처리, 다시 켜도 읽음 유지 |
| `popups` | 시작 팝업 순서: 광고 배너 → 투네애드 약관 동의 → 기프트 도착 |
| `window-restore` | 크기·위치를 바꾸고 바로 꺼도 다음 실행에 그대로 열림, 앱 전체를 꺼도 분리한 위젯 유지, 잘못 저장된 작은 크기는 버림 |
| `crew-sync` | 크리에이터 페이지에서 크루 방송 시작·종료 → 리모컨이 따라옴, 리모컨에서 종료 → 결과 화면 유지 |
| `jwt-refresh` | 크루 토큰 만료(401) → 새 토큰으로 다시 요청, 세션까지 만료되면 갱신 실패 기록 |
| `alertbox-queue` | 통합 알림창에서 지금 재생 중인 후원 한 건만 정확히 강조 (같은 후원 3건 연속) |
| `alertbox-skip` | 같은 후원 연타 + 스킵이 섞여도 재생 중인 한 건만 강조 |

### 웹 (`e2e/web/`) — vite preview로 띄운 웹 리모컨(목업 데이터)에서 확인

| 테스트 | 확인 내용 |
|---|---|
| `donation-tabs-width` | 후원 리스트의 세 탭이 같은 폭에서 표↔카드로 바뀌고, 가로 스크롤이 같은 폭에서 생기는지 |
| `preset-delete` | 프리셋 삭제 전 확인 창: 취소하면 그대로, 확인하면 그 프리셋만 삭제 |
| `quick-control-tabs` | 퀵 제어: 넓은 칸에서도 탭 + 버튼 두 개, 정지한 탭에 주황 점 |
| `usage-columns` | 후원 사용 위젯이 좁아져도 두 줄을 유지하다가, 이름이 잘릴 만큼 좁아지면 한 줄 |
| `button-rows` | 투표 만들기의 시·분·초가 한 줄, 럭키박스 번호·선택 버튼이 카드 폭을 꽉 채움 |
| `kind-icons-select` | 후원 리스트의 종류 아이콘, 묶음별로 켜고 끄는 후원 필터, 새 선택 목록을 마우스와 키보드로 고르기, SNS 로그인 아이콘 |
| `volume-rows` | 볼륨 제어 위젯을 가장 좁게 줄여도 끌어서 조절되는지, 넓으면 두 칸인지, 키보드 조작 |
| `filter-draw-options` | 후원 필터 창이 스크롤 없이 다 보이고 좁은 화면 밖으로 나가지 않는지, 뽑기 검색 옵션의 칸이 창 안에 있고 빠른 기간·초기화·검색이 되는지 |
| `vote-status` | Dock의 투표 진행·정지·예약 색, 좁은 칸·큰 글자에서 투표 버튼 글자가 넘치지 않음 |
| `dock-contrast` | 위젯 위에 겹친 Dock의 바탕·테두리가 위젯 바탕과 구분됨 (라이트·다크) |
| `dock-on-off` | Dock 아이콘: 켜진 위젯은 바탕이 채워지고, 꺼지면 비워짐 |
| `column-resize` | 후원 리스트 칸 넓이 조절 (선 왼쪽 칸만 변함, 48px까지 좁히기, 두 번 눌러 되돌리기, 다시 열어도 유지) |
| `content-column-drag` | 상품·일시 사이 선이 왼쪽 칸(상품)을 조절하고, 가로 스크롤한 상태에서도 마우스를 정확히 따라옴 |
| `seam-after-preset` | 프리셋 적용 직후 위젯 경계를 끌면 첫 번째 끌기부터 따라옴 |
| `dock-autohide` | Dock 자동 숨김·다시 나타남, 압정을 켜면 계속 보임 |
| `esc-cancel-placing` | 위젯을 추가하며 끄는 중 Esc → 취소되고 Dock이 다시 보임 |
| `language` | 언어를 바꾸면 바로 번역(`<html lang>` 포함), 한국어로 되돌리면 원문, 시간 표시도 계속 번역 |

## 파일 구성

```
e2e/
  run.mjs           실행기 (가짜 서버·vite preview 띄우기, xvfb, 요약)
  lib.mjs           테스트 공통 도우미 (ok, launchApp, loginToFake, openWeb …)
  fake-server.mjs   가짜 투네이션 서버
  desktop/*.test.mjs  설치형 테스트
  web/*.test.mjs      웹 테스트
  .out/             실행 결과 (git 제외)
```

## 테스트 추가하기

1. `e2e/desktop/` 또는 `e2e/web/`에 `이름.test.mjs` 파일을 만듭니다. 실행기가 `.test.mjs`로 끝나는 파일을 자동으로 찾습니다.
   (같은 폴더의 도우미 파일은 `.test.mjs`가 아닌 이름으로 두면 됩니다. 예: `desktop/alertbox.mjs`)
2. 확인은 모두 `ok(조건, '설명')`으로 합니다. 실패해도 테스트는 끝까지 진행하고, 요약에 `FAIL` 줄이 남습니다.
   참고로만 보여 줄 값은 `note('...')`로 출력합니다 (요약에 세지 않음).
3. 스크린샷 등 파일은 `out('파일이름.png')` 경로에 저장합니다.
4. 끝에 `app.close()` / `browser.close()`를 잊지 마세요.

설치형 테스트 예:

```js
import { ok, launchApp, loginToFake, layoutOf, fake, fakeLog, out } from '../lib.mjs';

const { app, w } = await launchApp({ layout: layoutOf({ donations: { x: 0, y: 0, w: 1, h: 1 } }) });
await loginToFake(app, w);                      // 가짜 서버로 로그인
await fake('/__push?k=donation');               // 서버에서 실시간 후원을 보냄
await w.waitForTimeout(700);
ok((await w.locator('body').innerText()).includes('웹소켓으로 왔어요'), '실시간 후원이 목록에 들어옴');
await w.screenshot({ path: out('live.png') });
await app.close();
```

웹 테스트 예:

```js
import { ok, launchBrowser, openWeb, layoutOf, VIEWPORT } from '../lib.mjs';

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: VIEWPORT });
await openWeb(page, { layout: layoutOf({ donations: { x: 0, y: 0, w: 1, h: 1 } }), settings: { theme: 'dark' } });
ok((await page.getByText('후원 리스트').count()) > 0, '후원 리스트가 보임');
await browser.close();
```

### lib.mjs 주요 도우미

| 이름 | 하는 일 |
|---|---|
| `ok(조건, 설명)` / `note(글)` | 확인 결과 보고 / 참고 출력 |
| `out(이름)` | 이 테스트 출력 폴더 안의 경로 |
| `launchApp({ layout, settings, profile })` | 빌드된 설치형 앱 실행. 같은 `profile`로 다시 띄우면 설정·로그인이 남아 있음 |
| `loginToFake(app, w)` | 서버 주소를 가짜 서버로 바꾸고 [투네이션 로그인] → 가짜 로그인 창 #go |
| `fake(경로)` / `fakeLog()` | 가짜 서버 조종 주소 부르기 / 받은 요청 기록 |
| `exportLog(app, w)` | [연동 기록 저장]을 실행해 저장된 JSON 읽기 |
| `captureOpenExternal(app)` / `openedUrls(app)` | 링크 새 창 열기를 가로채 연 주소 모으기 |
| `launchBrowser()` / `openWeb(page, { layout, settings })` | 크로미움 실행 / 웹 리모컨을 목업 자동 로그인 상태로 열기 |
| `layoutOf(tiles, presets)` / `setStorage(page, { layout, settings })` | 위젯 배치 만들기 / localStorage에 넣기 |
| `withFakeServer(fn)` | 가짜 서버를 새로 띄워 fn(url) 실행 후 끄기 (실행기가 테스트마다 사용) |

## 가짜 투네이션 서버 (`fake-server.mjs`)

실제 투네이션 서버 대신 로그인·후원 목록·설정·명령·웹소켓·크루 후원·시작 팝업 등을 같은 경로와 응답 모양으로 흉내 냅니다.
실행기가 **설치형 테스트마다 새로** 띄우므로, 앞 테스트에서 바꾼 상태(크루 방송, 토큰 등)가 다음 테스트에 남지 않습니다.
가짜 서버에서 로그인하면 hash는 `HASH1234567`, 토큰은 `JWTTOKEN123`입니다 (`lib.mjs`에서 `HASH`, `JWT`로 가져올 수 있음).

손으로 띄워 보려면 `node e2e/fake-server.mjs` (포트 4555).

테스트에서 쓰는 조종용 주소 (`/__`로 시작하는 주소는 요청 기록에 남지 않습니다):

| 주소 | 하는 일 |
|---|---|
| `/__log` | 지금까지 받은 요청 기록 `[{ method, path, body, auth, cookie }]` (웹소켓 연결은 `method: 'WS'`) |
| `/__push?k=donation` | 웹소켓으로 실시간 후원 1건 (가짜 알림창 대기열에도 넣음) |
| `/__push?k=remote&code=210&value=12` | 다른 기기에서 바꾼 리모컨 설정 패킷 |
| `/__push?k=video` · `k=painting` · `k=chat` | 수락 대기 영상 후원 · 그림 후원 · 트위치 채팅 1줄 |
| `/__push?k=kick` | 서버가 연결을 4001로 끊음 (강제 로그아웃) |
| `/__crewlive?on=0\|1` | 크루 방송 중 여부 (크리에이터 페이지에서 시작·종료한 것처럼) |
| `/__jwt?v=새토큰` | 서버 토큰 교체. 이후 크루 요청은 새 토큰이 아니면 401 |
| `/__popups?on=0\|1` | 시작 팝업(광고·약관·기프트 도착) 켜기/끄기 (기본: 끔) |
| `/__pop` | 팝업 관련으로 받은 요청 `{ agree, alertChange, block }` |
| `/__aboxskip` · `/__aboxget` | 가짜 알림창(LIVE2)에서 스킵 / 알림창이 지금 재생 중인 후원 시각 |
| `/__wp` · `/__wpconf` | 벽지 상태 보기 / 벽지 설정 변경 패킷 보내기 |
| `/__lazy` · `/__lag` · `/__sawauth` · `/__lazycount` | 로그인 직후 세션 문제 재현용 (지금 테스트에서는 쓰지 않음) |

가짜 통합 알림창 페이지: `/widget/alertbox/KEY123` · `LIVE2` · `LIVEQ`.
테스트에서 설정 `serverAlertbox`에 이 주소를 넣으면 리모컨이 그 알림창의 "지금 재생 중"을 읽어 갑니다 (`alertbox-*` 테스트 참고).
자세한 설명은 `fake-server.mjs` 맨 위 주석에 있습니다.
