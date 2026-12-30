# 투네이션 크리에이터 리모컨 (개편)

「리모컨 개편_상세기획 v0.21」(2026-06-22) 기준으로 만든 리모컨입니다.
하나의 코드로 세 가지를 만듭니다.

> **개발자는 [`docs/개발자-안내.md`](docs/개발자-안내.md)를 먼저 보세요.** 구조, 실서버에 붙이는 법(로그인 방식 포함), 기능 추가 방법, 테스트, 배포, 꼭 알아야 할 특이한 부분을 모았습니다.

| 결과물 | 내용 | 실행 |
|---|---|---|
| **설치형 리모컨** (Electron) | 위젯 조립형 캔버스 + 위젯 독립창 분리/복귀, 자석, 압정, 전역 단축키 | `npm run dev:desktop` |
| **PC 웹 리모컨** | 설치형과 같고 창 분리·압정·단축키만 없음 (p6, p86~87) | `npm run dev` |
| **모바일 웹 리모컨** | 화면 폭 768px 이하에서 모바일 전용 UI (p88~112) | `npm run dev` 후 모바일 폭 |
| **관리자 웹** | 이용자·버전 현황, 회원 검색·이용 정지, 점검 일정 (`docs/admin/관리자웹.md`) | `npm run dev` 후 `/admin/` |

**설치 파일 받기 (Windows):** https://github.com/caprisontoon/remote01/releases/latest/download/TOONA-Setup.exe
(릴리스 목록: https://github.com/caprisontoon/remote01/releases · 아직 코드 서명 전이라 스마트 앱 컨트롤이 켜진 PC에서는 설치가 막힌다)
2.0.2부터 설치형은 실행할 때 새 버전을 확인해 업데이트를 묻는다 (`docs/desktop/자동업데이트.md`).

> 방송 스튜디오(2.3.0~2.8.0)는 2.9.0에서 리모컨에서 빠지고 별도 프로그램 **투네이션 스튜디오**([caprisontoon/toona-studio](https://github.com/caprisontoon/toona-studio))로 옮겨졌다. 관련 문서(`docs/studio/`)도 그쪽으로 옮겼다.
**스마트 앱 컨트롤이 켜진 PC:** 설치형 대신 웹 리모컨을 Edge·Chrome에서 '앱으로 설치'(PWA)하면 서명 없이 앱처럼 쓸 수 있다 (`docs/desktop/웹앱설치.md`).

**웹에서 바로 보기 (GitHub Pages):** 웹 리모컨 https://caprisontoon.github.io/remote01/?autologin=1 · 관리자 웹 https://caprisontoon.github.io/remote01/admin/
(`.github/workflows/pages.yml`이 이 브랜치에 올릴 때마다 다시 배포한다. 목업 데이터.)

> 기존 AI Studio 프로토타입(2025-12-29)을 바탕으로 확장했습니다. 이전 코드는 git 기록에 남아 있습니다.

## 시작하기

```bash
npm install
npm run dev            # 웹 리모컨 (http://localhost:3000)
npm run dev:desktop    # 설치형 리모컨 (Vite + Electron)
npm test               # 단위 테스트
npm run e2e            # 실제 앱 시험 (가짜 투네이션 서버, e2e/README.md)
npm run typecheck
npm run dist:win       # Windows 설치 파일 (Windows에서 실행, 또는 CI 아티팩트)
# 릴리스: package.json version을 올려 푸시하면 release.yml이 설치 파일을 만들어 GitHub 릴리스 v<version>에 올림
npm run build:admin    # 관리자 웹 → dist-admin/ (설치형 패키지에는 들어가지 않음)
```

Windows 설치 파일(NSIS)은 Wine이 필요해 리눅스에서는 만들 수 없습니다.
`.github/workflows/desktop.yml`이 Windows 러너에서 `TOONA-Setup-<버전>.exe`를 만들어 아티팩트로 올립니다. 새 버전(`package.json`의 version)을 푸시하면 `.github/workflows/release.yml`이 같은 파일을 GitHub 릴리스에 올립니다.

### 화면 확인용 주소 옵션 (목업 백엔드)

| 쿼리 | 동작 |
|---|---|
| `?autologin=1` | 로그인 화면 건너뛰기 |
| `?fast=1` | 스플래시 대기 없음 |
| `?ad=0` | 광고 팝업 끄기 |
| `?maintenance=1` / `?update=1` / `?expired=1` | 점검 / 업데이트 / 로그인 만료 화면 |
| 아이디에 `multi` 포함 | 로그인 계정 선택 화면 (p32) |
| 비밀번호 `fail` | 로그인 실패 모달 |

## 디자인

시안 2(투네이션 브랜드, 다크 기본). 기준은 `docs/design/toona-design-tokens.md`이고, 참고 화면은 `docs/design/mockups/main-dark.html`이다.
색은 토큰 클래스만 쓴다(`bg-surface`, `text-text-secondary` …). Tailwind 기본 팔레트는 꺼 두었다.
마지막 적용 결과와 남은 판단 사항은 `docs/design/HANDOFF-01-결과.md`에 있다.

## 구조

자세한 구조와 데이터 흐름은 [`docs/개발자-안내.md`](docs/개발자-안내.md) 3절에 있습니다. 모든 소스 파일 맨 위에 역할 설명 주석이 있습니다.

```
src/            화면 (React) — 웹·설치형 공용
  api/          백엔드: backend.ts(인터페이스) · base.ts(공통) · mock.ts(목업) · serverBackend.ts + server/(실서버 기능별)
  state/        상태 저장소와 창 간 동기화
  shell/        타이틀바·Dock·캔버스·설정·로그인·벽지·독립창
  widgets/      위젯 (meta.ts 정보 · registry.tsx 목록)
  layout/       위젯 배치 엔진
  lib/          공용 규칙 (후원 노출·투표·크루·다국어 등)
  locales/      번역 사전 (en·ja·zh-TW·zh-CN)
  mobile/       모바일 웹 리모컨
  admin/        관리자 웹
electron/       설치형 메인 프로세스
  server/       투네이션 서버 통신 — endpoints.ts(서버 주소·로그인 방식 설정) · login/(방식별) · http · realtime · sessionStore
  alertboxMirror.ts  재생 중인 후원 싱크용 숨은 알림창
  main.ts · preload.ts · updater.ts · chat.ts · magnet.ts
e2e/            가짜 투네이션 서버 + 실제 앱 시험 (npm run e2e)
scripts/        빌드·개발 실행·앱 아이콘 만들기(npm run icons)·번역 확인(i18n-extract.cjs)
```

## 기획서 대응

| 기획서 | 구현 |
|---|---|
| p9~10 기본 구성·Dock | `shell/TitleBar.tsx`, `shell/Dock.tsx` (압정·자동 숨김, 대기 중 배지, 일시정지 깜빡임, 투표 상태) |
| p11, p18~25 도킹/엣지 인디케이터·그리드 정책 | `layout/grid.ts`, `shell/Canvas.tsx` |
| p12 레이아웃 프리셋 | `shell/Presets.tsx` |
| p13 알림, p14~16 설정 | `shell/TitleBar.tsx`(AlarmButton), `shell/Settings.tsx` |
| p19, p26 드레그 아웃/인, p27 자석, p28 압정 | `shell/Canvas.tsx`, `shell/Detached.tsx`, `electron/main.ts`, `electron/magnet.ts` |
| p30~36 스플래시·로그인·계정 선택·광고·점검·업데이트·만료 | `shell/Entry.tsx` |
| p37~59 후원 리스트 | `widgets/donations/*` |
| p61 퀵 제어 ~ p84 투네애드 | `widgets/*.tsx` |
| 채팅 위젯 (모니터링, 채팅 위젯 프로토타입에서 이식) | `widgets/Chat.tsx`, `chat/*` (`docs/chat/채팅위젯.md`) |
| p88~112 모바일 웹 | `mobile/MobileApp.tsx` (+ 위젯 공용) |

## 데이터 모드와 확인이 필요한 부분

- **목업**(기본): 가상 데이터로 화면과 동작을 확인합니다. 웹 리모컨은 항상 목업입니다.
- **투네이션 서버**(설치형): 설정 > 투네이션 연동에서 전환하고 로그인하면 실제 후원 목록·제어·대기 중인 후원·투표·크루·뽑기·투네애드·벽지·공지·채팅이 서버와 동작합니다. 기본 서버는 개발 서버(dev.toon.at)이며, 실서버로 바꾸는 법은 개발자 안내 4절에 있습니다.
- 실서비스 전에 확인할 것(아이디·비밀번호 로그인, SNS 로그인, 재생 중인 후원 싱크 방식, 릴리스·코드 서명 등)은 개발자 안내 11절에 모았습니다.
- **기획서 미정 사항**
  - 위젯·리모컨 최소 크기: Ground Control 기준 (리모컨 750×600, 위젯은 그룹 크기의 10%·하한 80×40px, 독립창 150×150)
  - p34 점검 화면 설명이 업데이트 팝업 문구로 되어 있음 → [새로 고침] 버튼만 구현
  - p64 영상 후원 메모("자동 재생 ON일 때만 대기")는 p14·p72와 반대 → p14·p72 기준(자동 재생 **OFF**일 때 대기)으로 구현
