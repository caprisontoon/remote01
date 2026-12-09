// 로그인 방법 'password': 앱 안에서 아이디·비밀번호로 로그인 (기존 설치형 앱 1.66.0과 같은 흐름).
//
// ⚠ 기존 앱 분석 기반 — 실서버에서 확인 필요.
//   기존 앱 코드를 읽어 옮긴 것이고(docs/analysis/기존-설치형-리모컨-분석.md 2장, docs/server/3차-API.md
//   '앱 안 로그인'), 실제 서버에 보내 본 적이 없다. 그래서 기본으로는 꺼 두었다 (endpoints.ts LOGIN_METHODS).
//   실서버에서 처음 켤 때 확인할 것은 아래 각 단계의 '확인 필요'에 적었다.
//
// 흐름
//  1. 캡차 창 (서버 주소)/login/captcha?service=controller&action=login
//     → 페이지 콘솔 '[CAPTCHA_POPUP] CAPTCHA_DONE {"statusCode":200,"result":{"token":…}}'
//  2. POST (통합 API 주소)/integration/v2/login  JSON {username, password}, 헤더 X-Turnstile-Token: <캡차 토큰>
//     → {statusCode, result}
//       200  → result.accessToken (로그인 토큰, JWT)
//       9200 → 추가 인증 창 /login/authentication?service=toonation&device=web 에 postMessage({code: <임시 토큰>})
//              → 콘솔 '[AUTH_POPUP] AUTH_DONE {"statusCode":200,"result":{"accessToken":…}}' (9998 = 다시 보내기)
//       9260·9265 캡차 실패, 8019 아이디·비밀번호 불일치, 8020 5회 이상 틀림, 8560 탈퇴 계정
//  3. GET (서버 주소)/dapi/streamer/social/accounts?itoken=<accessToken>
//     → {statusCode:200, result:[{socialType, nickname, withdrawState}]}  0개 = 연결 계정 없음, 여러 개 = 고르기
//  4. POST (서버 주소)/dapi/streamer/social/login  폼 itoken, social_type → result[고른 번호] = {hash, link_tag}
//  5. 세션 저장 {hash, linktag, jwt: accessToken}. 연결 계정(채팅 채널)은 다른 방법과 같이 로그인 뒤 화면이 받는다
//
// 이 파일은 electron 모듈을 직접 쓰지 않고 ctx(LoginContext)만 쓴다. 그래서 가짜 서버(가짜 ctx)로
// password.test.ts에서 흐름 전체를 시험할 수 있다. 실서버 응답이 다르면 아래 해석 함수만 고치면 된다.
import { fillPath, type LoginResult } from '../../../src/api/toonaServer';
import { LOGIN_PATHS } from '../endpoints';
import { LOGIN_CANCELLED, type PasswordLoginInput } from './shared';
import type { LoginContext, LoginMethod, LoginPopup, SocialAccount } from './types';

/** 서버가 돌려주는 결과 코드 (기존 앱 코드에서 읽은 값) */
export const PASSWORD_LOGIN_CODES = {
  ok: 200,
  needExtraAuth: 9200,
  extraAuthResend: 9998,
  captchaFailed: [9260, 9265],
  mismatch: 8019,
  tooManyFailures: 8020,
  withdrawn: 8560,
} as const;

/** 추가 인증 창에 코드를 다시 보내 달라는 요청(9998)을 몇 번까지 들어줄지 */
const MAX_AUTH_RESEND = 5;

export const passwordLogin: LoginMethod = {
  id: 'password',
  label: '아이디로 로그인',
  run: (ctx, input) => loginWithPassword(ctx, input),
};

/** 중간에 멈출 때 던지는 오류. message가 그대로 화면 안내가 된다 */
class Stop extends Error {}

export async function loginWithPassword(ctx: LoginContext, input: unknown): Promise<LoginResult> {
  const { username, password } = readInput(input);
  if (!username || !password) return { ok: false, error: '아이디와 비밀번호를 입력해 주세요.' };
  // 로그아웃 직후라면 쿠키 정리가 끝난 뒤에 시작한다 (캡차 창이 만든 쿠키가 지워지지 않게)
  await ctx.waitLogoutCleanup();
  try {
    const captcha = await solveCaptcha(ctx);
    let token = await requestLogin(ctx, username, password, captcha);
    if (token.extraAuth) token = { accessToken: await extraAuth(ctx, token.accessToken) };
    const accessToken = token.accessToken;
    const accounts = await socialAccounts(ctx, accessToken);
    const index = accounts.length === 1 ? 0 : await ctx.chooseAccount(accounts);
    if (index === null || !accounts[index]) throw new Stop(LOGIN_CANCELLED);
    const s = await socialLogin(ctx, accessToken, accounts[index], index);
    ctx.finishLogin({ hash: s.hash, linktag: s.linktag, jwt: accessToken, method: 'password' });
    ctx.log(`로그인 성공 (아이디, linktag=${s.linktag ?? '-'})`, [accessToken]);
    return { ok: true };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, error: e.message };
    return { ok: false, error: `로그인하지 못했습니다: ${(e as Error).message}` };
  }
}

function readInput(input: unknown): { username: string; password: string } {
  const i = (input ?? {}) as Partial<PasswordLoginInput>;
  return { username: typeof i.username === 'string' ? i.username.trim() : '', password: typeof i.password === 'string' ? i.password : '' };
}

/** {statusCode, result} 봉투 읽기. statusCode가 없으면 HTTP 상태를 쓴다 */
function envelope(status: number, body: unknown): { code: number; result: unknown } {
  const b = body && typeof body === 'object' ? (body as { statusCode?: unknown; result?: unknown }) : {};
  const code = Number(b.statusCode ?? status);
  return { code: Number.isFinite(code) ? code : status, result: b.result };
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

/** 창에서 결과 하나를 받는다. 닫거나 못 열면 멈춘다 */
async function nextMessage(popup: LoginPopup, what: string): Promise<unknown> {
  const m = await popup.next();
  if (m.kind === 'closed') throw new Stop(LOGIN_CANCELLED);
  if (m.kind === 'failed') throw new Stop(`${what} 창을 열지 못했습니다 (${m.reason}). 인터넷(사내망) 연결을 확인해 주세요.`);
  return m.data;
}

/** 1. 캡차 — 확인 필요: 캡차 페이지가 콘솔에 남기는 문구·모양이 기존 앱 때와 같은지 */
async function solveCaptcha(ctx: LoginContext): Promise<string> {
  const popup = ctx.openPopup({ url: ctx.host() + LOGIN_PATHS.captchaPopup, title: '투네이션 로그인 — 보안 확인', marker: '[CAPTCHA_POPUP] CAPTCHA_DONE' });
  try {
    const data = await nextMessage(popup, '보안 확인');
    const { code, result } = envelope(0, data);
    const token = str((result as { token?: unknown } | undefined)?.token);
    if (code !== PASSWORD_LOGIN_CODES.ok || !token) throw new Stop('보안 확인(캡차)을 통과하지 못했습니다. 다시 시도해 주세요.');
    return token;
  } finally {
    popup.close();
  }
}

/** 2. 아이디·비밀번호 보내기 — 확인 필요: 통합 API 주소, 헤더 이름(X-Turnstile-Token), 응답 봉투 */
async function requestLogin(ctx: LoginContext, username: string, password: string, captcha: string): Promise<{ accessToken: string; extraAuth?: boolean }> {
  const r = await ctx.request(ctx.apiBase() + LOGIN_PATHS.passwordLogin, {
    method: 'POST',
    json: { username, password },
    headers: { 'X-Turnstile-Token': captcha },
    noAuth: true,
    hideSent: true,
    secrets: [captcha],
  });
  const { code, result } = envelope(r.status, r.body);
  const accessToken = str((result as { accessToken?: unknown } | undefined)?.accessToken);
  const C = PASSWORD_LOGIN_CODES;
  if (code === C.ok && accessToken) return { accessToken };
  // 추가 인증: 응답의 임시 토큰을 추가 인증 창에 넘긴다 (확인 필요: 9200 응답에 어떤 값이 오는지)
  if (code === C.needExtraAuth && accessToken) return { accessToken, extraAuth: true };
  if ((C.captchaFailed as readonly number[]).includes(code)) throw new Stop('보안 확인(캡차)을 통과하지 못했습니다. 다시 시도해 주세요.');
  if (code === C.mismatch) throw new Stop('아이디 또는 비밀번호가 일치하지 않습니다.');
  if (code === C.tooManyFailures) throw new Stop('비밀번호를 5번 이상 틀렸습니다. [투네이션 로그인]으로 로그인해 주세요.');
  if (code === C.withdrawn) throw new Stop('탈퇴 신청한 계정입니다. 투네이션 웹사이트에서 계정을 복구한 뒤 다시 로그인해 주세요.');
  throw new Stop(`로그인하지 못했습니다 (코드 ${code}). 계속되면 [투네이션 로그인]으로 로그인해 주세요.`);
}

/** 2-1. 추가 인증 (9200) — 확인 필요: postMessage로 넘기는 값의 이름(code)과 결과 문구 */
async function extraAuth(ctx: LoginContext, tempToken: string): Promise<string> {
  const popup = ctx.openPopup({ url: ctx.host() + LOGIN_PATHS.extraAuthPopup, title: '투네이션 로그인 — 추가 인증', marker: '[AUTH_POPUP] AUTH_DONE' });
  try {
    await popup.post({ code: tempToken });
    for (let resend = 0; ; resend++) {
      const { code, result } = envelope(0, await nextMessage(popup, '추가 인증'));
      const accessToken = str((result as { accessToken?: unknown } | undefined)?.accessToken);
      if (code === PASSWORD_LOGIN_CODES.ok && accessToken) return accessToken;
      // 페이지가 코드를 다시 보내 달라고 하면 다시 보낸다
      if (code === PASSWORD_LOGIN_CODES.extraAuthResend && resend < MAX_AUTH_RESEND) {
        await popup.post({ code: tempToken });
        continue;
      }
      throw new Stop('추가 인증을 마치지 못했습니다. 다시 로그인해 주세요.');
    }
  } finally {
    popup.close();
  }
}

/** 3. 통합 계정에 묶인 방송 계정 목록 */
async function socialAccounts(ctx: LoginContext, accessToken: string): Promise<SocialAccount[]> {
  const r = await ctx.request(ctx.host() + fillPath(LOGIN_PATHS.socialAccounts, { itoken: accessToken }), { noAuth: true, secrets: [accessToken] });
  const { code, result } = envelope(r.status, r.body);
  if (code !== PASSWORD_LOGIN_CODES.ok || !Array.isArray(result)) throw new Stop(`연결된 방송 계정을 받지 못했습니다 (코드 ${code}).`);
  const list = result as { socialType?: unknown; nickname?: unknown; withdrawState?: unknown }[];
  if (!list.length) throw new Stop('이 계정에 연결된 방송 계정이 없습니다. 투네이션 웹사이트에서 방송 계정을 연결해 주세요.');
  // 탈퇴 신청한 계정: 기존 앱은 복구 창을 띄웠다. 여기서는 웹사이트에서 복구하도록 안내만 한다
  if (list.some((a) => a?.withdrawState === 'PENDING')) throw new Stop('탈퇴 신청한 계정입니다. 투네이션 웹사이트에서 계정을 복구한 뒤 다시 로그인해 주세요.');
  return list.map((a) => ({ socialType: String(a?.socialType ?? ''), nickname: String(a?.nickname ?? '') }));
}

/** 4. 고른 방송 계정으로 로그인 → 알림창 해시 — 확인 필요: result가 배열인지, 고른 번호로 꺼내는지 */
async function socialLogin(ctx: LoginContext, accessToken: string, account: SocialAccount, index: number): Promise<{ hash: string; linktag?: string }> {
  const r = await ctx.request(ctx.host() + LOGIN_PATHS.socialLogin, { method: 'POST', form: { itoken: accessToken, social_type: account.socialType }, noAuth: true, secrets: [accessToken] });
  const { code, result } = envelope(r.status, r.body);
  // 기존 앱은 result[고른 번호]를 읽었다. 하나만 오면 그것을 쓴다
  const item = (Array.isArray(result) ? (result.length === 1 ? result[0] : result[index]) : result) as { hash?: unknown; link_tag?: unknown } | undefined;
  const hash = str(item?.hash);
  if (code !== PASSWORD_LOGIN_CODES.ok || !hash) throw new Stop(`방송 계정으로 로그인하지 못했습니다 (코드 ${code}).`);
  return { hash, linktag: str(item?.link_tag) };
}
