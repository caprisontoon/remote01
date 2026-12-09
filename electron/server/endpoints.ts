// 투네이션 서버 주소·경로를 모아 둔 곳 (설치형 메인 프로세스 전용).
// 서버 주소나 로그인 방법을 바꿀 때는 이 파일만 보면 된다. 다른 파일에는 주소를 직접 쓰지 않는다.
//
// ── 실서버(운영 toon.at)에 붙이려면 ─────────────────────────────────────────────
//  1. DEFAULT_SERVER_HOST를 SERVER_HOSTS.production으로 바꾼다.
//     - 처음 설치한 PC(또는 설정에서 서버 주소를 비운 PC)에만 적용된다. 이미 쓰던 PC는 서버 주소가
//       userData/toona-server.json에 저장돼 있어서, 설정 > 투네이션 연동 > 서버 주소에서 바꾸거나 그 파일을 지운다.
//  2. 나머지는 서버 주소에서 자동으로 정해진다. 운영이면:
//     - 통합 API: https://api.toon.at (defaultApiHost)
//     - 실시간 웹소켓: wss://ws.toon.at (knownSocketBases)
//     - 투네애드(광고) 서버: https://ad.toon.at (toonaAdHost)
//     운영과 규칙이 다른 서버를 쓰게 되면 아래 함수만 고친다.
//  3. 로그인 화면에 보일 방법은 LOGIN_METHODS에서 고른다 (아이디·비밀번호 로그인을 켜는 법도 거기에 적었다).
//
// 데이터 API 경로(알림 목록·일시정지·볼륨 등)는 화면(src/api/serverBackend.ts)과 함께 쓰므로
// src/api/toonaServer.ts의 PATHS에 있다. 여기서는 DATA_PATHS라는 이름으로 다시 내보내기만 한다.
import { PATHS } from '../../src/api/toonaServer';
import { ALERTBOX_URL, TOONATION_WS } from '../../src/api/toonation';
import type { LoginMethodId } from './login/shared';

// ---------------------------------------------------------------- 서버 주소

/** 알려진 투네이션 서버. 개발·스테이징 서버는 사내망에서만 접속된다 */
export const SERVER_HOSTS = {
  production: 'https://toon.at',
  development: 'https://dev.toon.at',
} as const;

/** 서버 주소를 정하지 않았을 때 붙는 서버. 실서버로 바꾸려면 SERVER_HOSTS.production으로 */
export const DEFAULT_SERVER_HOST: string = SERVER_HOSTS.development;

// ---------------------------------------------------------------- 로그인 방법

/**
 * 로그인 화면에 보여 줄 로그인 방법 (보여 주는 순서대로).
 *  - 'web': 투네이션 웹 로그인 창. 아이디·SNS·캡차를 웹페이지가 처리해 가장 안전하다.
 *  - 'controller': 웹 리모컨 주소 붙여 넣기. 로그인 토큰(JWT)이 없어 크루 후원 등 통합 API는 쓰지 못한다.
 *  - 'password': 앱 안 아이디·비밀번호 로그인 (기존 설치형 앱 방식). 기존 앱 분석으로 만든 것이라
 *    실서버에서 아직 확인하지 않았다. 켜려면 여기에 'password'를 넣고, 화면 쪽 serverBackend.serverLogin이
 *    'password'를 받도록 바뀌었는지 확인한다 (electron/server/login/password.ts 머리말 참고).
 * 설정 화면의 '웹 리모컨 주소로 연결'은 이 목록과 관계없이 늘 쓸 수 있다.
 */
export const LOGIN_METHODS: readonly LoginMethodId[] = ['web', 'controller'];

/** 로그인에 쓰는 경로. 모두 서버 주소(toon.at) 기준이고, passwordLogin만 통합 API 주소(api.toon.at) 기준이다 */
export const LOGIN_PATHS = {
  /** 웹 로그인 창이 여는 로그인 페이지 */
  webLoginPage: '/streamer/login',
  /** 로그인 쿠키로 세션 묻기 → {hash, linktag, toonnation_api_jwt} */
  session: '/service/login/session',
  /** 연결된 방송 계정(채팅 채널) */
  linkedAccounts: '/service/login/linked_accounts/{hash}',
  /** 웹 리모컨 페이지 (웹소켓 주소를 찾을 때도 읽는다) */
  controllerPage: '/widget/controller/{hash}',
  // ↓ 아이디·비밀번호 로그인 (기존 앱 분석 기반 — 실서버에서 확인 필요, docs/server/3차-API.md)
  /** 캡차 창. 콘솔에 '[CAPTCHA_POPUP] CAPTCHA_DONE {json}'을 남긴다 */
  captchaPopup: '/login/captcha?service=controller&action=login',
  /** 통합 API 주소 기준. JSON {username, password} + 헤더 X-Turnstile-Token */
  passwordLogin: '/integration/v2/login',
  /** 추가 인증 창 (응답 코드 9200). 콘솔에 '[AUTH_POPUP] AUTH_DONE {json}'을 남긴다 */
  extraAuthPopup: '/login/authentication?service=toonation&device=web',
  /** 통합 계정에 묶인 방송(SNS) 계정 목록 */
  socialAccounts: '/dapi/streamer/social/accounts?itoken={itoken}',
  /** 고른 방송 계정으로 로그인 → 알림창 해시 */
  socialLogin: '/dapi/streamer/social/login',
} as const;

/** 데이터 API 경로 (화면과 함께 쓰는 표, src/api/toonaServer.ts) */
export const DATA_PATHS = PATHS;

/** 범용 요청(server.call, 2단계 위젯)이 쓸 수 있는 경로 접두어 */
export const CALL_PREFIXES = ['/streamer/', '/service/', '/dapi/', '/crewdonation/', '/integration/'];

// ---------------------------------------------------------------- 서버 주소에서 정해지는 주소

/** 통합 API 주소 (크루 후원·아이디 로그인): 운영 api.toon.at, 스테이징 stgapi.toon.at, 개발 devapi.toon.at(확인됨) */
export function defaultApiHost(host: string): string {
  const h = new URL(host).host;
  if (h === 'toon.at' || h === 'www.toon.at') return 'https://api.toon.at';
  if (/^stg\.toon\.at$/.test(h)) return 'https://stgapi.toon.at';
  // 개발 서버: 크리에이터 페이지(dev.toon.at)의 크루 후원 요청에서 확인 (2026-12-04)
  if (/^dev\d*\.toon\.at$/.test(h)) return 'https://devapi.toon.at';
  return host;
}

/** 투네애드(광고) 서버: 운영 ad.toon.at, 개발 devad.toon.at(개발 크리에이터 페이지가 쓰는 주소), 그 밖의 서버는 앞에 ad를 붙여 추정 */
export function toonaAdHost(host: string): string {
  const u = new URL(host);
  if (u.host === 'toon.at' || u.host === 'www.toon.at') return 'https://ad.toon.at';
  const m = /^([a-z]+)\.toon\.at$/.exec(u.host);
  if (m) return `https://${m[1]}ad.toon.at`;
  return `${u.protocol}//${u.host}`;
}

/** 확인된 실시간(웹소켓) 주소: 운영 wss://ws.toon.at, 개발·스테이징 서버 wss://<호스트>:8444 (웹 리모컨이 쓰는 주소) */
export function knownSocketBases(serverHost: string): string[] {
  if (serverHost === 'toon.at') return ['wss://ws.toon.at'];
  if (/^(dev\d*|stg)\.toon\.at$/.test(serverHost)) return [`wss://${serverHost}:8444`];
  return [];
}

/** 확인된 주소로 안 될 때 차례로 시도해 보는 추정 주소 (dev-ws.…, ws-dev.…, devws.…, ws.dev.…, dev.…) */
export function guessedSocketBases(serverHost: string): string[] {
  const sub = serverHost.split('.')[0];
  const rest = serverHost.split('.').slice(1).join('.');
  if (!sub || !rest) return [];
  return [`wss://${sub}-ws.${rest}`, `wss://ws-${sub}.${rest}`, `wss://${sub}ws.${rest}`, `wss://ws.${serverHost}`, `wss://${serverHost}`];
}

// ---------------------------------------------------------------- 그 밖의 주소

/** server.fetchText(그림 후원 획 데이터 등)가 받을 수 있는 도메인: 투네이션 사이트와 CDN(*.toona.xyz) */
export const TEXT_FETCH_DOMAIN = /(^|\.)(toon\.at|toona\.xyz)$/;

/** 영상 후원 미리보기(유튜브 embed)에 붙이는 Referer. 파일(file://) 페이지는 Referer가 없어 유튜브가 재생을 막는다 */
export const YOUTUBE_EMBED_REFERER = 'https://toon.at/';

/**
 * 목업 모드의 '알림창 URL로 실시간 후원 받기'(electron/toonation.ts)가 쓰는 주소. 늘 운영 서버다.
 * 환경 변수는 로컬 가짜 서버로 검증할 때만 쓴다.
 */
export const ALERTBOX_FEED = {
  pageBase: process.env.TOONA_ALERTBOX_BASE ?? ALERTBOX_URL,
  socketBase: process.env.TOONA_WS_BASE ?? TOONATION_WS,
  origin: 'https://toon.at',
};
