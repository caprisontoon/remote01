// 로그인 방법 'web': 투네이션 웹 로그인 창.
// 아이디·비밀번호·캡차·SNS 로그인은 모두 웹페이지가 처리하고, 리모컨은 로그인이 끝난 뒤 같은 쿠키로
// /service/login/session을 물어 알림창 해시·linktag·로그인 토큰(JWT)을 받는다.
//
// 흐름
//  1. 로그인 전에 서버 세션 쿠키를 먼저 받아 둔다 (아래 '빈 세션' 설명)
//  2. 로그인 창(SERVER_PARTITION 쿠키 사용)에 /streamer/login을 연다. SNS 팝업도 같은 쿠키의 새 창으로 열린다
//  3. 창이 /streamer/… (대시보드 등)로 넘어가면 로그인이 끝난 것 → 창을 숨기고 세션을 묻는다
//  4. 세션이 오면 저장하고 창을 닫는다. 안 오면 잠깐씩 기다리며 몇 번 더 묻는다 (서버가 세션을 만드는 중일 수 있다)
// 개발 서버에서 실제로 겪은 문제와 그 대응을 날짜와 함께 주석으로 남겼다. 고칠 때 참고한다.
import { BrowserWindow } from 'electron';
import { parseLoginSession, type HttpResult, type LoginResult } from '../../../src/api/toonaServer';
import { LOGIN_PATHS } from '../endpoints';
import { SERVER_PARTITION } from '../sessionStore';
import { hostAndPath } from '../urlRules';
import { LOGIN_CANCELLED } from './shared';
import type { LoginContext, LoginMethod } from './types';

/** 로그인 뒤 페이지가 다 뜬 다음 세션을 묻기 전에 기다리는 시간 */
const SESSION_SETTLE_MS = 1500;
/** 로그인 직후 세션 확인: 바로 한 번, 그 뒤 잠깐씩 기다리며 다시 (모두 약 11초) */
const SESSION_RETRY_MS = [0, 400, 700, 1200, 2000, 3000, 4000];

const WINDOW_PREFS = { partition: SERVER_PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true };

/** 열려 있는 로그인 창 (한 번에 하나만) */
let loginWin: BrowserWindow | null = null;

export const webLogin: LoginMethod = {
  id: 'web',
  label: '투네이션 로그인',
  run: (ctx) => loginWithWeb(ctx),
};

async function loginWithWeb(ctx: LoginContext): Promise<LoginResult> {
  if (loginWin && !loginWin.isDestroyed()) {
    loginWin.focus();
    return { ok: false, error: '로그인 창이 이미 열려 있습니다.' };
  }
  await ctx.waitLogoutCleanup();
  const host = new URL(ctx.host());
  const sessionUrl = () => `${ctx.host()}${LOGIN_PATHS.session}`;
  const loginPageUrl = () => `${ctx.host()}${LOGIN_PATHS.webLoginPage}`;
  // 로그아웃으로 쿠키를 지운 뒤 첫 로그인은 서버 세션이 만들어지지 않는 일이 있었다 (2026-12-04 연동 기록:
  // 대시보드는 로그인된 채로 /service/login/session이 계속 {} → 같은 창에서 한 번 더 로그인하면 성공).
  // 서버 세션 쿠키가 없을 때 로그인하면 로그인 정보가 서버 세션에 묶이지 않는 것으로 보여, 로그인 전에 세션 쿠키를 먼저 받아 둔다
  await recordCookies(ctx, '로그인 창 열기 전');
  try {
    // 서버에 닿지 않으면 로그인 창이 늦게 뜨지 않도록 3초까지만 기다린다 (접속 오류 안내는 로그인 창이 한다)
    await Promise.race([ctx.request(sessionUrl(), { noAuth: true }), new Promise((_, rej) => setTimeout(() => rej(new Error('3초 안에 응답 없음')), 3000))]);
  } catch (e) {
    ctx.log(`로그인 전 세션 준비 실패: ${(e as Error).message}`);
  }
  await recordCookies(ctx, '세션 준비 뒤');
  return new Promise((resolve) => {
    let done = false;
    // 세션 없이 대시보드까지 간 경우, 창을 닫지 않고 로그인 화면으로 한 번 되돌려 다시 로그인하게 한다
    let relogged = false;
    const finish = (r: LoginResult) => {
      if (done) return;
      done = true;
      ctx.session.webRequest.onCompleted(null);
      if (loginWin && !loginWin.isDestroyed()) loginWin.close();
      loginWin = null;
      resolve(r);
    };
    const win = new BrowserWindow({
      width: 480,
      height: 780,
      parent: ctx.parent ?? undefined,
      title: `투네이션 로그인 (${host.host})`,
      autoHideMenuBar: true,
      webPreferences: WINDOW_PREFS,
    });
    loginWin = win;
    // 진단용 기록: 로그인 창이 지나가는 페이지와 요청 결과 (주소는 호스트·경로만, 쿼리는 남기지 않는다)
    const wcId = win.webContents.id;
    ctx.session.webRequest.onCompleted({ urls: ['*://*/*'] }, (d) => {
      if (d.webContentsId !== wcId || !['mainFrame', 'subFrame', 'xhr'].includes(d.resourceType)) return;
      let where = d.url;
      try {
        const x = new URL(d.url);
        where = `${x.host}${x.pathname}`;
      } catch {
        /* 그대로 */
      }
      ctx.log(`로그인 창 ${d.resourceType === 'mainFrame' ? '페이지' : '요청'}: ${d.method} ${where} → ${d.statusCode}`);
    });
    // SNS 로그인 팝업은 같은 세션(쿠키)의 새 창으로 연다
    win.webContents.setWindowOpenHandler(() => ({
      action: 'allow',
      overrideBrowserWindowOptions: { parent: win, autoHideMenuBar: true, webPreferences: WINDOW_PREFS },
    }));
    let checking = false;
    const check = async (raw: string) => {
      let u: URL;
      try {
        u = new URL(raw);
      } catch {
        return;
      }
      if (u.host !== host.host) return;
      if (u.pathname.startsWith('/streamer/login') && u.searchParams.get('error') === '10') {
        return finish({ ok: false, error: '탈퇴 신청한 계정입니다. 투네이션 웹사이트에서 계정을 복구한 뒤 다시 로그인해 주세요.' });
      }
      // 로그인이 끝나면 /streamer/… (대시보드 등)로 넘어간다. SNS 로그인이 돌아오는 /streamer/redirect는 세션을 만드는 중이라 다음 페이지를 기다린다
      if (!u.pathname.startsWith('/streamer') || u.pathname.startsWith('/streamer/login') || u.pathname.startsWith('/streamer/redirect') || checking) return;
      checking = true;
      ctx.log(`로그인 창 이동: ${u.origin}${u.pathname}`);
      void recordCookies(ctx, '로그인 뒤');
      // 로그인 정보를 확인하는 동안(1~2초) 크리에이터 페이지가 보이지 않게 창을 숨긴다. 확인에 실패해 창을 계속 쓸 때만 다시 보여 준다
      if (!win.isDestroyed()) win.hide();
      ctx.emit({ type: 'loginCheck', state: 'checking' });
      const showAgain = () => {
        if (done || win.isDestroyed()) return;
        win.show();
        ctx.emit({ type: 'loginCheck', state: 'waiting' });
      };
      try {
        // 페이지가 스스로 로그인 마무리(쿠키 정리·로그인 확인)를 끝낼 때까지 기다렸다가 묻는다.
        // 너무 일찍 /service/login/session을 부르면 개발 서버에서 막 만든 로그인이 풀리는 일이 있었다 (2026-12-04 연동 기록:
        // 대시보드 이동 0.02초 뒤에 물으면 그 뒤로 계속 {} → 페이지도 로그인 화면으로, 페이지가 먼저 끝난 뒤 물으면 정상)
        if (!win.isDestroyed() && win.webContents.isLoading()) {
          await new Promise<void>((r) => {
            const t = setTimeout(r, 10_000);
            win.webContents.once('did-finish-load', () => {
              clearTimeout(t);
              r();
            });
          });
        }
        await new Promise((r) => setTimeout(r, SESSION_SETTLE_MS));
        if (done) return;
        // 로그인 직후에는 서버가 세션을 만드는 중이라 첫 요청에 세션이 없을 수 있다 → 잠깐씩 기다리며 다시 묻는다
        let last: HttpResult | null = null;
        for (const [i, wait] of SESSION_RETRY_MS.entries()) {
          if (done) return;
          if (wait) await new Promise((r) => setTimeout(r, wait));
          if (done) return;
          // 새 로그인이므로 이전 세션의 토큰은 보내지 않는다 (쿠키로만 확인)
          last = await ctx.request(sessionUrl(), { noAuth: true });
          const s = parseLoginSession(last.body);
          if (s) {
            ctx.finishLogin(s);
            ctx.log(`로그인 성공 (웹, linktag=${s.linktag ?? '-'}, ${i + 1}번째 확인)`);
            return finish({ ok: true });
          }
          // 로그인 창 페이지에서 직접 물어본다 (창이 가진 쿠키 그대로). 앱 쪽 요청과 결과가 다르면 기록에 남긴다
          const viaPage = win.isDestroyed()
            ? null
            : await win.webContents.executeJavaScript(`fetch(${JSON.stringify(LOGIN_PATHS.session)}, { credentials: 'include' }).then((r) => r.json()).catch(() => null)`, true).catch(() => null);
          const s2 = parseLoginSession(viaPage);
          if (s2) {
            ctx.finishLogin(s2);
            ctx.log(`로그인 성공 (웹, 로그인 창에서 확인, linktag=${s2.linktag ?? '-'}, ${i + 1}번째 확인)`);
            return finish({ ok: true });
          }
          // 해시가 없는 JSON이 와도 서버가 세션을 만드는 중일 수 있어 끝까지 다시 확인한다 (실제 개발 서버에서 간헐적으로 발생)
          ctx.log(`세션 확인 ${i + 1}/${SESSION_RETRY_MS.length}: 해시 없음 (HTTP ${last.status}, ${describeBody(last.body)})`);
        }
        const isObject = !!last?.body && typeof last.body === 'object';
        ctx.log(`세션 없음 (${u.pathname}, HTTP ${last?.status}, ${isObject ? 'JSON' : '페이지'})`);
        await recordCookies(ctx, '세션 없음');
        // 빈 세션({})이면 이번 로그인이 서버 세션에 묶이지 않은 것. 이제는 세션 쿠키가 생겼으니 같은 창에서 한 번 더 로그인하게 한다
        const empty = isObject && !Array.isArray(last!.body) && Object.keys(last!.body as object).length === 0;
        if (empty && !relogged && !win.isDestroyed()) {
          relogged = true;
          ctx.log('빈 세션 → 로그인 화면으로 되돌려 한 번 더 로그인 요청');
          win.webContents.once('did-finish-load', () => {
            if (win.isDestroyed()) return;
            void win.webContents.executeJavaScript(bannerScript('로그인 확인이 끝나지 않았어요. 한 번만 더 로그인해 주세요.'), true).catch(() => undefined);
          });
          void win.loadURL(loginPageUrl());
          showAgain();
          return;
        }
        if (isObject) {
          const msg = serverMessage(last!.body);
          return finish({ ok: false, error: `로그인은 되었지만 크리에이터(알림창) 정보를 받지 못했습니다. 크리에이터 계정인지 확인해 주세요.${msg ? ` (서버: ${msg})` : ''} 크리에이터 계정이 맞다면 다시 로그인해 주시고, 계속되면 로그인 화면 아래 [연동 기록 저장]으로 기록을 보내 주세요.` });
        }
        // 세션 대신 페이지가 온다 = 아직 로그인되지 않음
        if (u.pathname.startsWith('/streamer/dashboard')) {
          return finish({ ok: false, error: '로그인 상태를 확인하지 못했습니다. 잠시 뒤 다시 로그인해 주세요. 계속되면 로그인 화면 아래 [연동 기록 저장]으로 기록을 보내 주세요.' });
        }
        // 대시보드가 아닌 중간 페이지면 창을 닫지 않고 다음 이동을 기다린다
        showAgain();
      } catch (e) {
        finish({ ok: false, error: `세션을 받지 못했습니다: ${(e as Error).message}` });
      } finally {
        checking = false;
      }
    };
    win.webContents.on('did-navigate', (_e, url) => void check(url));
    win.webContents.on('did-navigate-in-page', (_e, url) => void check(url));
    win.webContents.on('did-fail-load', (_e, code, desc, url, isMain) => {
      if (isMain && code !== -3) {
        // 주소의 쿼리(OAuth code·state 등)는 내보내는 연동 기록에 남기지 않는다
        ctx.log(`로그인 창 불러오기 실패: ${desc} (${hostAndPath(url)})`);
        let failed = host.host;
        try {
          failed = new URL(url).host || host.host;
        } catch {
          /* 주소를 못 읽으면 서버 주소로 안내 */
        }
        finish({ ok: false, error: `${failed}에 접속할 수 없습니다 (${desc}). ${failed === host.host ? '사내망에 연결되어 있는지 확인해 주세요.' : '인터넷 연결을 확인해 주세요.'}` });
      }
    });
    win.on('closed', () => finish({ ok: false, error: LOGIN_CANCELLED }));
    void win.loadURL(loginPageUrl());
  });
}

/** 로그인 창 맨 위에 파란 안내 띠를 띄우는 스크립트 (페이지 동작에는 영향 없음) */
function bannerScript(text: string): string {
  return `(() => { const d = document.createElement('div'); d.textContent = ${JSON.stringify(text)}; d.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:2147483647;padding:12px 16px;background:#3b82f6;color:#fff;font:600 14px/1.4 sans-serif;text-align:center;pointer-events:none'; document.body.appendChild(d); })()`;
}

/** 진단용: 서버 주소에 붙는 쿠키 이름만 기록한다 (값은 남기지 않는다) */
async function recordCookies(ctx: LoginContext, when: string) {
  try {
    const list = await ctx.session.cookies.get({ url: ctx.host() });
    const names = [...new Set(list.map((c) => c.name))].sort();
    ctx.log(`쿠키(${when}): ${names.length ? names.join(', ') : '없음'}`);
  } catch {
    /* 기록 실패는 무시 */
  }
}

/** 기록용: 응답 모양만 (값은 남기지 않는다) */
function describeBody(b: unknown): string {
  if (b === null || b === undefined) return '빈 응답';
  if (typeof b === 'string') return `페이지 ${b.length}자`;
  if (typeof b === 'object') return `JSON 키: ${Object.keys(b as object).slice(0, 12).join(', ') || '(없음)'}`;
  return typeof b;
}

/** 서버가 보낸 안내 문구가 있으면 꺼낸다 */
function serverMessage(b: unknown): string {
  if (!b || typeof b !== 'object') return '';
  const r = b as Record<string, unknown>;
  const m = [r.message, r.msg, r.error, r.reason].find((x) => typeof x === 'string' && x.trim());
  return typeof m === 'string' ? m.trim().slice(0, 120) : '';
}
