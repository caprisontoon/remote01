// 로그인 방법이 지켜야 할 모양과, 로그인 방법에게 넘겨주는 도구(LoginContext).
// 로그인 방법(web.ts, controller.ts, password.ts …)은 ToonaServer 안을 직접 만지지 않고 ctx만 쓴다.
// 그래서 새 방법을 더하거나 고칠 때 이 폴더만 보면 되고, ctx를 가짜로 만들어 단위 시험도 할 수 있다 (password.test.ts).
import type { BrowserWindow, Session } from 'electron';
import type { LoginResult, ServerEvent } from '../../../src/api/toonaServer';
import type { RequestOptions, RequestResult } from '../http';
import type { StoredSession } from '../sessionStore';
import type { LoginMethodId } from './shared';

export interface LoginMethod {
  id: LoginMethodId;
  /** 로그인 화면 버튼 이름 */
  label: string;
  /** 로그인을 끝까지 진행한다. 성공하면 ctx.finishLogin을 부르고 { ok: true }를 돌려준다 */
  run(ctx: LoginContext, input: unknown): Promise<LoginResult>;
}

/** 로그인 창(캡차·추가 인증)에서 받은 결과 */
export type PopupMessage =
  /** 페이지가 콘솔에 남긴 표시 메시지 뒤의 JSON (JSON이 아니면 문자열 그대로) */
  | { kind: 'message'; data: unknown }
  /** 사용자가 창을 닫음 */
  | { kind: 'closed' }
  /** 페이지를 불러오지 못함 */
  | { kind: 'failed'; reason: string };

/** 작은 로그인 창 하나 (popup.ts가 만든다) */
export interface LoginPopup {
  /** 다음 결과를 기다린다. 창이 닫힌 뒤에는 늘 closed */
  next(): Promise<PopupMessage>;
  /** 페이지에 window.postMessage로 데이터를 보낸다 (페이지가 다 뜬 뒤) */
  post(data: unknown): Promise<void>;
  close(): void;
}

export interface PopupOptions {
  /** 열 주소 (전체 주소) */
  url: string;
  /** 창 제목 */
  title: string;
  /** 페이지가 결과를 알릴 때 콘솔에 남기는 앞부분 (예: '[CAPTCHA_POPUP] CAPTCHA_DONE') */
  marker: string;
}

/** 통합 계정에 묶인 방송 계정 하나 (password 방법) */
export interface SocialAccount {
  socialType: string;
  nickname: string;
}

/** 로그인 방법에게 넘겨주는 도구 */
export interface LoginContext {
  /** 지금 서버 주소 (https://dev.toon.at 꼴). 설정에서 바뀔 수 있어 쓸 때마다 부른다 */
  host(): string;
  /** 지금 통합 API 주소 (https://devapi.toon.at 꼴) */
  apiBase(): string;
  /** 로그인 창을 띄울 부모 창 */
  parent: BrowserWindow | null;
  /** 로그인 쿠키 저장 공간 (SERVER_PARTITION). 웹 로그인 창·캡차 창·서버 요청이 같은 쿠키를 쓴다 */
  session: Session;
  /** 서버 요청 (http.ts serverRequest). 서버 주소·통합 API 주소로만 보낸다 */
  request(url: string, o?: RequestOptions): Promise<RequestResult>;
  /**
   * 로그인 성공: 실시간 연결을 정리하고 세션을 암호화해 저장한다.
   * host를 주면 서버 주소도 그 주소로 바꾼다 (웹 리모컨 주소처럼 주소 안에 서버가 들어 있을 때).
   */
  finishLogin(s: StoredSession, o?: { host?: string }): void;
  /** 로그아웃 직후라 쿠키를 지우는 중이면 끝날 때까지 기다린다 (새 로그인 쿠키까지 지워지지 않게) */
  waitLogoutCleanup(): Promise<void>;
  /** 연동 기록에 한 줄 남기기. secrets: 아직 세션에 없지만 가려야 하는 값 */
  log(text: string, secrets?: string[]): void;
  emit(ev: ServerEvent): void;
  /** 작은 로그인 창 열기 (캡차·추가 인증) */
  openPopup(o: PopupOptions): LoginPopup;
  /** 방송 계정이 여러 개일 때 하나 고르기. 취소하면 null */
  chooseAccount(list: SocialAccount[]): Promise<number | null>;
}
