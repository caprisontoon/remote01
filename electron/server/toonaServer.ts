// 투네이션 서버 연동의 입구 (설치형 메인 프로세스). main.ts가 하나 만들어 server:* IPC로 화면에 연결한다.
// 기존 설치형 리모컨과 같은 방식으로 통신한다 (브라우저 CORS 제약이 없는 메인 프로세스에서 호출).
// 응답을 리모컨 화면 상태로 바꾸는 일은 화면 쪽(src/api/serverBackend.ts)이 한다.
//
// 이 클래스는 부품을 묶기만 한다. 실제 일은 각 파일에 있다:
//  - endpoints.ts      서버 주소·경로 (실서버로 바꿀 때 여기)
//  - login/            로그인 방법들 (web·controller·password). login(방법, 입력)으로 부른다
//  - sessionStore.ts   설정·로그인 세션 저장 (safeStorage 암호화)
//  - http.ts           서버 요청 (쿠키 + 로그인 토큰, 정해진 주소로만)
//  - realtime.ts       실시간 웹소켓 (후원 알림·다른 기기 변경)
//  - activityLog.ts    연동 기록 (비밀값 가림) → [연동 기록 저장]
//  - toonaAd.ts        투네애드 약관 동의
//  - urlRules.ts       주소 안전 규칙
import { BrowserWindow, app, dialog, net, session, type Session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { channelsFrom, fillPath, parseLoginSession, type HttpResult, type LoginResult, type ServerCall, type ServerCommand, type ServerEvent, type ServerFetch, type ServerInfo } from '../../src/api/toonaServer';
import { sendRequest } from '../netUtil';
import { ActivityLog } from './activityLog';
import { DATA_PATHS, DEFAULT_SERVER_HOST, LOGIN_PATHS, TEXT_FETCH_DOMAIN, defaultApiHost, toonaAdHost } from './endpoints';
import { serverRequest, type RequestOptions, type RequestResult } from './http';
import { enabledLoginMethods, findLoginMethod } from './login';
import { openLoginPopup } from './login/popup';
import type { LoginMethodInfo, SessionMethod } from './login/shared';
import type { LoginContext } from './login/types';
import { RealtimeSocket } from './realtime';
import { SERVER_PARTITION, ServerSettingsFile, type StoredSession } from './sessionStore';
import { agreeToonaAd } from './toonaAd';
import { isAllowedCallUrl, isAllowedSocketBase, normalizeHost } from './urlRules';

/** 화면에 돌려주는 연결 정보. 메인 프로세스에서는 password 방법도 담을 수 있다 */
export type DesktopServerInfo = Omit<ServerInfo, 'method'> & { method?: SessionMethod };

export class ToonaServer {
  private store = new ServerSettingsFile();
  private sess: StoredSession | null = this.store.readSession();
  private log = new ActivityLog(() => [this.sess?.hash, this.sess?.jwt]);
  private record = this.log.record;
  private realtime = new RealtimeSocket({
    hash: () => this.sess?.hash,
    host: () => this.store.data.host,
    manualBase: () => this.store.data.wsBase,
    detectedBase: () => this.store.data.wsDetected,
    rememberDetected: (base) => {
      if (this.store.data.wsDetected === base) return;
      this.store.data.wsDetected = base;
      this.store.save();
    },
    controllerPage: async () => {
      try {
        const r = await this.request(this.url(LOGIN_PATHS.controllerPage));
        return typeof r.body === 'string' ? r.body : null;
      } catch {
        return null;
      }
    },
    emit: (ev) => this.emit(ev),
    record: (kind, text, body) => this.record(kind, text, body),
    forcedLogout: (message) => {
      // 로그아웃 버튼과 달리 쿠키는 지우지 않는다 (예전 동작 그대로)
      this.saveSession(null);
      this.onLogout();
      this.emit({ type: 'forceLogout', message });
    },
  });
  /** 로그아웃 때 지우는 쿠키·저장소 정리. 끝나기 전에 다시 로그인하면 새 로그인 쿠키까지 지워지므로 기다린다 */
  private clearing: Promise<void> | null = null;
  private refreshing: Promise<boolean> | null = null;

  /** onLogout: 로그아웃(주소 변경 포함) 때 메인 프로세스의 채팅·알림창 미러도 멈추게 한다 */
  constructor(
    private emit: (ev: ServerEvent) => void,
    private onLogout: () => void = () => undefined,
  ) {}

  private get ses(): Session {
    return session.fromPartition(SERVER_PARTITION);
  }

  private saveSession(s: StoredSession | null) {
    this.sess = s;
    this.store.writeSession(s);
  }

  info(): DesktopServerInfo {
    const d = this.store.data;
    const s = this.sess;
    return { host: d.host, wsBase: d.wsBase, apiHost: d.apiHost ?? '', apiDefault: defaultApiHost(d.host), loggedIn: !!s, method: s?.method, linktag: s?.linktag, hasToken: !!s?.jwt, channels: s?.channels ?? {} };
  }

  /** 서버 주소 바꾸기. 주소가 바뀌면 로그인 세션은 지운다 */
  configure(host: string, wsBase: string, apiHost?: string) {
    const d = this.store.data;
    // 해시·토큰이 평문으로 나가지 않게 https만 받는다 (이 PC의 테스트 서버 http://127.0.0.1 등은 예외)
    const h = host.trim() ? normalizeHost(host) : DEFAULT_SERVER_HOST;
    if (!h) throw new Error('서버 주소는 https:// 주소여야 합니다.');
    const w = wsBase.trim().replace(/\/+$/, '');
    if (w && !isAllowedSocketBase(w)) throw new Error('웹소켓 주소는 wss:// 로 시작해야 합니다.');
    const api = apiHost === undefined ? undefined : apiHost.trim() ? normalizeHost(apiHost) : '';
    if (api === null) throw new Error('통합 API 주소는 https:// 주소여야 합니다.');
    const prevApi = this.apiBase();
    if (h !== d.host) {
      this.logout();
      delete d.wsDetected;
    }
    d.host = h;
    d.wsBase = w;
    if (api !== undefined) d.apiHost = api;
    // 통합 API 주소만 바뀌어도 로그인 토큰을 새 주소로 그냥 보내지 않도록 로그아웃한다.
    // 화면은 새로고침하지 않으므로 강제 로그아웃으로 알려 다시 로그인하게 한다
    if (this.sess?.jwt && this.apiBase() !== prevApi) {
      this.logout();
      this.emit({ type: 'forceLogout', message: '통합 API 주소가 바뀌어 로그아웃했습니다. 다시 로그인해 주세요.' });
    }
    this.store.save();
    return this.info();
  }

  // ------------------------------------------------------------------ 로그인

  /** 로그인 화면에 보여 줄 로그인 방법 (endpoints.ts LOGIN_METHODS) */
  loginMethods(): LoginMethodInfo[] {
    return enabledLoginMethods();
  }

  /**
   * 로그인. method는 login/의 방법 이름, input은 방법마다 다르다 (controller: 주소, password: {username, password}).
   * onlyEnabled: 로그인 화면에서 부를 때는 켜진 방법만 (설정 화면의 '웹 리모컨 주소로 연결'은 false로 부른다)
   */
  async login(method: string, input: unknown, parent: BrowserWindow | null, onlyEnabled = true): Promise<LoginResult> {
    const m = findLoginMethod(method, onlyEnabled);
    if (!m) return { ok: false, error: `사용할 수 없는 로그인 방법입니다: ${method}` };
    return m.run(this.loginContext(parent), input);
  }

  /** 로그인 방법에게 넘겨주는 도구 (login/types.ts LoginContext) */
  private loginContext(parent: BrowserWindow | null): LoginContext {
    return {
      host: () => this.store.data.host,
      apiBase: () => this.apiBase(),
      parent,
      session: this.ses,
      request: (url, o) => this.request(url, o),
      finishLogin: (s, o) => {
        const d = this.store.data;
        // 웹 리모컨 주소처럼 다른 서버의 세션이면 서버 주소를 바꾸고, 그 서버에 맞는 웹소켓 주소를 다시 찾게 한다
        if (o?.host && o.host !== d.host) {
          d.host = o.host;
          delete d.wsDetected;
          d.wsBase = '';
        }
        // 이전 세션의 실시간 연결이 남아 있으면 끊는다 (새 세션으로는 화면이 다시 연결한다)
        this.realtime.disconnect();
        this.saveSession(s);
      },
      waitLogoutCleanup: async () => {
        if (!this.clearing) return;
        this.record('info', '로그아웃 정리가 끝나기를 기다린 뒤 로그인 창을 엽니다');
        await this.clearing;
      },
      log: (text, secrets) => this.record('info', text, undefined, secrets),
      emit: (ev) => this.emit(ev),
      openPopup: (o) => openLoginPopup({ ...o, parent, partition: SERVER_PARTITION }),
      chooseAccount: async (list) => {
        const opts = {
          type: 'question' as const,
          title: '방송 계정 선택',
          message: '로그인할 방송 계정을 골라 주세요.',
          buttons: [...list.map((a) => `${a.nickname || '(이름 없음)'} · ${a.socialType}`), '취소'],
          cancelId: list.length,
          noLink: true,
        };
        const r = parent ? await dialog.showMessageBox(parent, opts) : await dialog.showMessageBox(opts);
        return r.response < list.length ? r.response : null;
      },
    };
  }

  /** 로그인 직후: 연결된 방송 채널(채팅용)을 받아 세션에 넣는다 */
  async refreshChannels() {
    if (!this.sess) return;
    try {
      const r = await this.request(this.url(LOGIN_PATHS.linkedAccounts), { method: 'POST', form: {} });
      const channels = channelsFrom(r.body);
      if (this.sess) this.saveSession({ ...this.sess, channels });
    } catch {
      /* 채널 없이 둔다 (채팅만 연결되지 않는다) */
    }
  }

  /**
   * 로그인 세션(쿠키)으로 새 통합 API 토큰을 받는다. 같은 계정일 때만 바꾼다. 동시에 여러 번 부르면 한 번만 묻는다.
   * (password 방법으로 받은 세션도 쿠키가 있으면 같은 길로 갱신된다고 보고 있다 — 실서버에서 확인 필요)
   */
  private refreshToken(): Promise<boolean> {
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      try {
        const cur = this.sess;
        if (!cur?.jwt) return false;
        const r = await this.request(`${this.store.data.host}${LOGIN_PATHS.session}`, { noAuth: true });
        const s = parseLoginSession(r.body);
        if (!s?.jwt || s.hash !== cur.hash) {
          this.record('info', `로그인 토큰 갱신 실패 (${s ? '다른 계정' : '로그인 세션 만료'})`);
          return false;
        }
        if (s.jwt === cur.jwt) return false;
        this.saveSession({ ...cur, jwt: s.jwt });
        this.record('info', '로그인 토큰이 만료되어 새로 받았습니다');
        return true;
      } catch {
        return false;
      } finally {
        setTimeout(() => (this.refreshing = null), 0);
      }
    })();
    return this.refreshing;
  }

  logout() {
    this.realtime.disconnect();
    this.saveSession(null);
    this.onLogout();
    // 로그인 쿠키·저장소를 지운다. 오래 걸릴 수 있어(캐시 포함 시) 캐시는 빼고, 끝날 때까지 다음 로그인 창을 열지 않는다
    const started = Date.now();
    const p: Promise<void> = this.ses
      .clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage'] })
      .catch(() => undefined)
      .then(() => {
        this.record('info', `로그아웃: 로그인 정보 지움 (${Date.now() - started}ms)`);
        if (this.clearing === p) this.clearing = null;
      });
    this.clearing = p;
    this.record('info', '로그아웃');
  }

  // ------------------------------------------------------------------ 요청

  /** 서버 주소 + 경로. {hash}는 지금 세션의 알림창 해시로 채운다 */
  private url(p: string, vars: Record<string, string | number> = {}) {
    return this.store.data.host + fillPath(p, { hash: this.sess?.hash ?? '', ...vars });
  }

  /** 통합 API 주소: 직접 지정한 값 → 서버 주소에서 정한 값 (endpoints.ts defaultApiHost) */
  apiBase(): string {
    return this.store.data.apiHost || defaultApiHost(this.store.data.host);
  }

  request(url: string, o: RequestOptions = {}): Promise<RequestResult> {
    // 설정한 서버·통합 API 주소로만 보낸다
    return serverRequest({ bases: [this.store.data.host, this.apiBase()], session: this.ses, jwt: this.sess?.jwt, record: this.record }, url, o);
  }

  /** 투네이션 도메인의 텍스트 받기 (그림 후원 획 데이터 등). 쿠키·토큰은 보내지 않는다 */
  async fetchText(url: string): Promise<string | null> {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    const sameServer = u.origin === new URL(this.store.data.host).origin;
    if (!sameServer && (u.protocol !== 'https:' || !TEXT_FETCH_DOMAIN.test(u.hostname))) return null;
    try {
      const res = await sendRequest(net.request({ url: u.toString(), method: 'GET' }), 15_000);
      this.record('http', `GET ${u.origin}${u.pathname} → ${res.status} (${res.body.length}바이트)`);
      return res.status === 200 ? res.body.toString('utf-8') : null;
    } catch {
      return null;
    }
  }

  /**
   * 범용 요청 (2단계 위젯). 경로는 정해진 접두어만 허용하고, {hash}는 로그인 세션의 해시로 채운다.
   * download가 있으면 응답을 파일로 저장한다 (저장 창).
   */
  async call(c: ServerCall, parent: BrowserWindow | null): Promise<HttpResult & { saved?: string }> {
    if (!this.sess) throw new Error('로그인이 필요합니다.');
    const base = c.base === 'api' ? this.apiBase() : this.store.data.host;
    const url = base + fillPath(c.path, { hash: this.sess.hash, ...(c.vars ?? {}) });
    // 접두어는 주소를 정리한 뒤(/service/../x, %2e%2e 등을 푼 뒤)의 최종 경로로 확인한다. 실제 요청도 이 정리된 경로로 간다
    if (!isAllowedCallUrl(url, base)) throw new Error(`허용되지 않은 경로: ${c.path}`);
    // 폼 값 '{hash}'는 세션 해시로 채운다 (화면은 해시를 모른다)
    const hash = this.sess.hash;
    const form = c.form ? Object.fromEntries(Object.entries(c.form).map(([k, v]) => [k, v === '{hash}' ? hash : v])) : undefined;
    const send = () => this.request(url, { method: c.method, form, json: c.json, binary: !!c.download });
    let r = await send();
    // 통합 API(크루 후원)의 로그인 토큰은 유효 기간이 있다. 만료(401)면 로그인 세션으로 새 토큰을 받아 한 번 더 보낸다
    // (기존 앱은 401이면 로그아웃했다. 2026-12-07 사흘 뒤 다시 켜자 '크루 후원 정보를 받지 못했습니다: HTTP 401')
    if (c.base === 'api' && isUnauthorized(r) && (await this.refreshToken())) r = await send();
    if (!c.download || !r.buffer) return { status: r.status, body: r.body };
    const opts = { defaultPath: path.join(app.getPath('downloads'), r.fileName ?? c.download), filters: [{ name: '파일', extensions: [path.extname(r.fileName ?? c.download).slice(1) || '*'] }] };
    const d = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts);
    if (d.canceled || !d.filePath) return { status: r.status, body: null };
    fs.writeFileSync(d.filePath, r.buffer);
    return { status: r.status, body: null, saved: d.filePath };
  }

  /** 로그인된 상태에서 데이터 받기 (공지는 로그인 전에도) */
  async fetch(what: ServerFetch): Promise<HttpResult> {
    if (!this.sess && what !== 'notice') throw new Error('로그인이 필요합니다.');
    return this.request(this.url(DATA_PATHS[what]));
  }

  async command(c: ServerCommand): Promise<HttpResult> {
    if (!this.sess) throw new Error('로그인이 필요합니다.');
    const P = DATA_PATHS;
    switch (c.name) {
      case 'pause':
        return this.request(this.url(P.switchAlert), { form: { type: c.type, on: c.on ? 1 : 0 } });
      case 'switch':
        return this.request(this.url(P.switchAlert), { form: { type: c.type, on: c.on ? 1 : 0, platform_version: '' } });
      case 'volume':
        return this.request(this.url(P.volumeSet), { form: { type: c.type, volume: Math.round(c.value) } });
      case 'skip':
        return this.request(this.url(c.path));
      case 'replay':
        return this.request(this.url(P.replay, { hash: c.time, type: c.replayType }), { method: 'POST', form: {} });
      case 'block': {
        // 개발 서버는 block 값을 숫자(1/0)로 읽는다 ('true'를 보내면 FormatException).
        // 기존 앱은 true/false를 보냈으므로, 숫자가 거절되면 true/false로 한 번 더 보낸다
        const r = await this.request(this.url(P.blockDonator, { block: c.on ? '1' : '0', acc: c.acc }));
        const bad = r.status >= 400 || (typeof r.body === 'string' && /Exception/.test(r.body));
        return bad ? this.request(this.url(P.blockDonator, { block: String(c.on), acc: c.acc })) : r;
      }
    }
  }

  /** 투네애드 서비스 약관 동의/거절 (toonaAd.ts) */
  async toonaAdAgree(agree: boolean): Promise<{ ok: boolean; error?: string }> {
    if (!this.sess) return { ok: false, error: '로그인이 필요합니다.' };
    return agreeToonaAd({ adHost: toonaAdHost(this.store.data.host), linktag: this.sess.linktag ?? '', agree, record: this.record });
  }

  // ------------------------------------------------------------------ 실시간

  async connect() {
    await this.realtime.connect();
  }

  disconnect() {
    this.realtime.disconnect();
  }

  // ------------------------------------------------------------------ 연동 기록

  /** 화면 쪽에서 남기는 진단 기록 */
  note(text: string, body?: unknown) {
    this.record('info', text, body);
  }

  /** extra: 함께 넣을 기록 (main.ts가 창 기록을 넘긴다) */
  async exportLog(parent: BrowserWindow | null, extra: Record<string, unknown> = {}): Promise<{ ok: boolean; path?: string }> {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    const opts = { defaultPath: path.join(app.getPath('downloads'), `toona-연동기록-${stamp}.json`), filters: [{ name: 'JSON', extensions: ['json'] }] };
    const r = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return { ok: false };
    const d = this.store.data;
    const data = {
      app: app.getVersion(),
      exportedAt: new Date().toISOString(),
      host: d.host,
      wsBase: d.wsBase || d.wsDetected || '(자동)',
      loggedIn: !!this.sess,
      loginMethod: this.sess?.method,
      socket: this.realtime.stateLabel(),
      entries: this.log.list(),
      ...extra,
    };
    fs.writeFileSync(r.filePath, JSON.stringify(data, null, 2));
    return { ok: true, path: r.filePath };
  }
}

/** 인증 만료: HTTP 401 또는 통합 API 봉투의 statusCode 401 */
function isUnauthorized(r: HttpResult): boolean {
  if (r.status === 401) return true;
  const b = r.body as { statusCode?: unknown } | null;
  return !!b && typeof b === 'object' && Number(b.statusCode) === 401;
}
