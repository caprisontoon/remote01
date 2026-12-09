// password.ts(아이디·비밀번호 로그인) 시험. 실서버 대신 가짜 ctx로 서버 응답과 캡차·추가 인증 창을 흉내 낸다.
// 기존 앱 분석으로 정한 흐름(캡차 → /integration/v2/login → 9200 추가 인증 → 방송 계정 → 해시)이 그대로 도는지 본다.
// 실서버 응답 모양이 다르게 확인되면 여기 가짜 응답도 같이 고친다.
import { describe, expect, it, vi } from 'vitest';
import type { HttpResult } from '../../../src/api/toonaServer';
import type { RequestOptions } from '../http';
import type { StoredSession } from '../sessionStore';
import { loginWithPassword } from './password';
import { LOGIN_CANCELLED } from './shared';
import type { LoginContext, LoginPopup, PopupMessage, PopupOptions } from './types';

const HOST = 'https://dev.toon.at';
const API = 'https://devapi.toon.at';

type Route = (url: string, o: RequestOptions) => HttpResult | undefined;

/** 가짜 창: 열리면 미리 정한 결과를 차례로 내놓는다. post로 받은 값은 기록한다 */
function fakePopup(script: PopupMessage[]) {
  const posted: unknown[] = [];
  let closed = false;
  const popup: LoginPopup = {
    next: async () => script.shift() ?? { kind: 'closed' },
    post: async (d) => void posted.push(d),
    close: () => void (closed = true),
  };
  return { popup, posted, isClosed: () => closed };
}

/** 가짜 서버 ctx. routes가 요청마다 응답을 정한다 */
function fakeCtx(o: { routes: Route[]; popups: Record<string, PopupMessage[]>; choose?: number | null }) {
  const requests: { url: string; o: RequestOptions }[] = [];
  const opened: Record<string, ReturnType<typeof fakePopup>> = {};
  let saved: StoredSession | null = null;
  const ctx: LoginContext = {
    host: () => HOST,
    apiBase: () => API,
    parent: null,
    session: {} as LoginContext['session'],
    request: async (url, opts = {}) => {
      requests.push({ url, o: opts });
      for (const r of o.routes) {
        const res = r(url, opts);
        if (res) return res;
      }
      return { status: 404, body: null };
    },
    finishLogin: (s) => void (saved = s),
    waitLogoutCleanup: async () => undefined,
    log: () => undefined,
    emit: () => undefined,
    openPopup: (p: PopupOptions) => {
      const key = p.marker;
      opened[key] = fakePopup(o.popups[key] ?? []);
      return opened[key].popup;
    },
    chooseAccount: vi.fn(async () => (o.choose === undefined ? 0 : o.choose)),
  };
  return { ctx, requests, opened, saved: () => saved };
}

const CAPTCHA = '[CAPTCHA_POPUP] CAPTCHA_DONE';
const AUTH = '[AUTH_POPUP] AUTH_DONE';
const captchaOk: PopupMessage = { kind: 'message', data: { statusCode: 200, result: { token: 'turnstile-token' } } };
const input = { username: 'creator', password: 'pa"ss' };

const loginReply = (statusCode: number, accessToken?: string): Route => (url) =>
  url === `${API}/integration/v2/login` ? { status: 200, body: { statusCode, result: accessToken ? { accessToken } : {} } } : undefined;
const accountsReply = (list: unknown[]): Route => (url) =>
  url.startsWith(`${HOST}/dapi/streamer/social/accounts?itoken=`) ? { status: 200, body: { statusCode: 200, result: list } } : undefined;
const socialLoginReply = (result: unknown): Route => (url) =>
  url === `${HOST}/dapi/streamer/social/login` ? { status: 200, body: { statusCode: 200, result } } : undefined;

describe('loginWithPassword', () => {
  it('logs in with captcha → login → single account', async () => {
    const f = fakeCtx({
      routes: [loginReply(200, 'jwt-1'), accountsReply([{ socialType: 'twitch', nickname: '방송인' }]), socialLoginReply([{ hash: 'alert-hash', link_tag: 'tag1' }])],
      popups: { [CAPTCHA]: [captchaOk] },
    });
    expect(await loginWithPassword(f.ctx, input)).toEqual({ ok: true });
    expect(f.saved()).toEqual({ hash: 'alert-hash', linktag: 'tag1', jwt: 'jwt-1', method: 'password' });
    // 로그인 요청: 통합 API 주소, 캡차 토큰 헤더, 비밀번호는 기록에 남기지 않음
    const login = f.requests[0];
    expect(login.url).toBe(`${API}/integration/v2/login`);
    expect(login.o.json).toEqual({ username: 'creator', password: 'pa"ss' });
    expect(login.o.headers).toEqual({ 'X-Turnstile-Token': 'turnstile-token' });
    expect(login.o.hideSent).toBe(true);
    expect(login.o.noAuth).toBe(true);
    // 계정 목록: itoken을 주소에 넣고, 기록에서 가리도록 secrets로 넘긴다
    expect(f.requests[1].url).toBe(`${HOST}/dapi/streamer/social/accounts?itoken=jwt-1`);
    expect(f.requests[1].o.secrets).toEqual(['jwt-1']);
    expect(f.requests[2].o.form).toEqual({ itoken: 'jwt-1', social_type: 'twitch' });
    expect(f.ctx.chooseAccount).not.toHaveBeenCalled();
    expect(f.opened[CAPTCHA].isClosed()).toBe(true);
  });

  it('runs the extra-auth popup on 9200 and resends on 9998', async () => {
    const f = fakeCtx({
      routes: [loginReply(9200, 'temp-token'), accountsReply([{ socialType: 'google', nickname: 'a' }]), socialLoginReply({ hash: 'h2', link_tag: 't2' })],
      popups: {
        [CAPTCHA]: [captchaOk],
        [AUTH]: [
          { kind: 'message', data: { statusCode: 9998 } },
          { kind: 'message', data: { statusCode: 200, result: { accessToken: 'jwt-final' } } },
        ],
      },
    });
    expect(await loginWithPassword(f.ctx, input)).toEqual({ ok: true });
    expect(f.opened[AUTH].posted).toEqual([{ code: 'temp-token' }, { code: 'temp-token' }]);
    expect(f.saved()).toMatchObject({ hash: 'h2', linktag: 't2', jwt: 'jwt-final', method: 'password' });
    expect(f.requests[1].url).toContain('itoken=jwt-final');
  });

  it('asks which account when there are several and uses that index', async () => {
    const f = fakeCtx({
      routes: [
        loginReply(200, 'jwt'),
        accountsReply([{ socialType: 'twitch', nickname: 'a' }, { socialType: 'naver', nickname: 'b' }]),
        socialLoginReply([{ hash: 'first' }, { hash: 'second', link_tag: 'b' }]),
      ],
      popups: { [CAPTCHA]: [captchaOk] },
      choose: 1,
    });
    expect(await loginWithPassword(f.ctx, input)).toEqual({ ok: true });
    expect(f.ctx.chooseAccount).toHaveBeenCalledWith([{ socialType: 'twitch', nickname: 'a' }, { socialType: 'naver', nickname: 'b' }]);
    expect(f.requests[2].o.form).toMatchObject({ social_type: 'naver' });
    expect(f.saved()?.hash).toBe('second');
  });

  it('treats a closed captcha window or a cancelled choice as cancel', async () => {
    const closed = fakeCtx({ routes: [], popups: { [CAPTCHA]: [{ kind: 'closed' }] } });
    expect(await loginWithPassword(closed.ctx, input)).toEqual({ ok: false, error: LOGIN_CANCELLED });
    expect(closed.requests).toHaveLength(0);

    const cancel = fakeCtx({
      routes: [loginReply(200, 'jwt'), accountsReply([{ socialType: 'a' }, { socialType: 'b' }])],
      popups: { [CAPTCHA]: [captchaOk] },
      choose: null,
    });
    expect(await loginWithPassword(cancel.ctx, input)).toEqual({ ok: false, error: LOGIN_CANCELLED });
    expect(cancel.saved()).toBeNull();
  });

  it('maps server error codes to messages and saves nothing', async () => {
    const cases: [number, RegExp][] = [
      [8019, /일치하지 않습니다/],
      [8020, /5번 이상/],
      [8560, /탈퇴/],
      [9260, /캡차/],
      [9265, /캡차/],
      [1234, /코드 1234/],
    ];
    for (const [code, msg] of cases) {
      const f = fakeCtx({ routes: [loginReply(code)], popups: { [CAPTCHA]: [captchaOk] } });
      const r = await loginWithPassword(f.ctx, input);
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error).toMatch(msg);
      expect(f.saved()).toBeNull();
    }
  });

  it('stops on no linked account, a withdrawn account, or a missing hash', async () => {
    const none = fakeCtx({ routes: [loginReply(200, 'jwt'), accountsReply([])], popups: { [CAPTCHA]: [captchaOk] } });
    expect(await loginWithPassword(none.ctx, input)).toMatchObject({ ok: false, error: expect.stringMatching(/연결된 방송 계정이 없습니다/) });

    const withdrawn = fakeCtx({ routes: [loginReply(200, 'jwt'), accountsReply([{ socialType: 'a', withdrawState: 'PENDING' }])], popups: { [CAPTCHA]: [captchaOk] } });
    expect(await loginWithPassword(withdrawn.ctx, input)).toMatchObject({ ok: false, error: expect.stringMatching(/탈퇴/) });

    const noHash = fakeCtx({ routes: [loginReply(200, 'jwt'), accountsReply([{ socialType: 'a' }]), socialLoginReply([{}])], popups: { [CAPTCHA]: [captchaOk] } });
    expect(await loginWithPassword(noHash.ctx, input)).toMatchObject({ ok: false });
    expect(noHash.saved()).toBeNull();
  });

  it('rejects empty input without opening anything', async () => {
    const f = fakeCtx({ routes: [], popups: {} });
    expect(await loginWithPassword(f.ctx, { username: ' ', password: 'x' })).toMatchObject({ ok: false });
    expect(Object.keys(f.opened)).toHaveLength(0);
  });

  it('reports a network error as a failure', async () => {
    const f = fakeCtx({ routes: [() => { throw new Error('서버 응답이 없습니다 (15초).'); }], popups: { [CAPTCHA]: [captchaOk] } });
    expect(await loginWithPassword(f.ctx, input)).toEqual({ ok: false, error: '로그인하지 못했습니다: 서버 응답이 없습니다 (15초).' });
  });
});
