// 투네이션 서버(기본: 개발 서버 https://dev.toon.at) 연동 — 설치형 메인 프로세스.
// 기존 설치형 리모컨과 같은 방식으로 통신한다 (브라우저 CORS 제약이 없는 메인 프로세스에서 호출).
//  - 로그인: 투네이션 웹 로그인 창(캡차·SNS는 웹페이지가 처리) → 쿠키로 /service/login/session → 알림창 해시
//           또는 웹 리모컨 주소(/widget/controller/{hash})
//  - 요청: 알림 목록·리모컨 설정 받기, 일시정지·건너뛰기·볼륨·켜기/끄기 명령 보내기
//  - 실시간: wss://…/base64({auth: 해시, service:"alertcontroller"}), 12초마다 #ping
//  - 연동 기록: 요청·응답·웹소켓 메시지를 최근 400개까지 보관하고, 비밀값을 가려 파일로 내보낸다
// 응답을 리모컨 화면 상태로 바꾸는 일은 렌더러(src/api/serverBackend.ts)가 한다.
import { BrowserWindow, app, dialog, net, safeStorage, session, type Session } from 'electron';
import nacl from 'tweetnacl';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { NetTimeoutError, dropSocket, sendRequest } from './netUtil';
import {
  CLOSE_REASON,
  DEFAULT_SERVER_HOST,
  PATHS,
  fillPath,
  findSocketBase,
  maskSecrets,
  channelsFrom,
  parseControllerUrl,
  parseLoginSession,
  socketUrl,
  type HttpResult,
  type LoginResult,
  type ServerCommand,
  type ServerEvent,
  type ServerFetch,
  type ServerInfo,
  type ServerCall,
  type ServerSession,
} from '../src/api/toonaServer';

export const PARTITION = 'persist:toona-server';
/** 로그인 직후 세션 확인: 바로 한 번, 그 뒤 잠깐씩 기다리며 다시 (모두 약 11초) */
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
/** 로그인 뒤 페이지가 다 뜬 다음 세션을 묻기 전에 기다리는 시간 */
const SESSION_SETTLE_MS = 1500;
const SESSION_RETRY_MS = [0, 400, 700, 1200, 2000, 3000, 4000];
const PING_MS = 12_000;
const RECONNECT_MS = 10_000;
const LOG_MAX = 400;

interface Saved {
  host: string;
  /** 통합 API 주소 (크루 후원 등). 비우면 서버 주소에서 정한다 */
  apiHost?: string;
  /** 직접 지정한 웹소켓 주소 (비우면 자동으로 찾는다) */
  wsBase: string;
  /** 자동으로 찾아 연결에 성공했던 주소 */
  wsDetected?: string;
  /** 로그인 세션 (safeStorage로 암호화한 base64) */
  session?: string;
}

interface LogEntry {
  at: string;
  kind: 'http' | 'ws' | 'info';
  text: string;
  body?: string;
}

export class ToonaServer {
  private file = path.join(app.getPath('userData'), 'toona-server.json');
  private saved: Saved = { host: DEFAULT_SERVER_HOST, wsBase: '' };
  private sess: ServerSession | null = null;
  private ws: WebSocket | null = null;
  /** 연결 중(아직 열리지 않은) 소켓과 그 시도를 끝내는 함수. 끊기·로그아웃 때 함께 멈춘다 */
  private pending: { ws: WebSocket; done: (ok: boolean) => void } | null = null;
  /** 실시간 연결 세대. 끊기·새 연결마다 올려, 늦게 열린 이전 소켓이 끼어들지 못하게 한다 */
  private socketGen = 0;
  private pingTimer: NodeJS.Timeout | undefined;
  private retryTimer: NodeJS.Timeout | undefined;
  private missedPongs = 0;
  private socketWanted = false;
  private log: LogEntry[] = [];
  private loginWin: BrowserWindow | null = null;
  /** 로그아웃 때 지우는 쿠키·저장소 정리. 끝나기 전에 다시 로그인하면 새 로그인 쿠키까지 지워지므로 기다린다 */
  private clearing: Promise<void> | null = null;

  /** onLogout: 로그아웃(주소 변경 포함) 때 메인 프로세스의 채팅·알림창 미러도 멈추게 한다 */
  constructor(
    private emit: (ev: ServerEvent) => void,
    private onLogout: () => void = () => undefined,
  ) {
    try {
      this.saved = { ...this.saved, ...JSON.parse(fs.readFileSync(this.file, 'utf-8')) };
    } catch {
      /* 처음 실행 */
    }
    // 예전에 저장된 주소가 지금 규칙(https, 이 PC의 http만 예외)에 맞지 않으면 기본 서버로 되돌리고 세션은 버린다
    if (normalizeHost(this.saved.host) !== this.saved.host) {
      this.saved.host = DEFAULT_SERVER_HOST;
      delete this.saved.session;
      delete this.saved.wsDetected;
    }
    if (this.saved.apiHost && normalizeHost(this.saved.apiHost) !== this.saved.apiHost) delete this.saved.apiHost;
    if (this.saved.session) {
      try {
        const raw = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(this.saved.session, 'base64')) : Buffer.from(this.saved.session, 'base64').toString();
        this.sess = JSON.parse(raw);
      } catch {
        this.sess = null;
      }
    }
  }

  private get ses(): Session {
    return session.fromPartition(PARTITION);
  }

  private persist() {
    try {
      fs.writeFileSync(this.file, JSON.stringify(this.saved, null, 2));
    } catch {
      /* 저장 실패는 무시 (다음 실행에 다시 로그인) */
    }
  }

  /** 로그인 직후: 연결된 방송 채널(채팅용)을 받아 세션에 넣는다 */
  async refreshChannels() {
    if (!this.sess) return;
    try {
      const r = await this.request(this.url('/service/login/linked_accounts/{hash}'), { method: 'POST', form: {} });
      const channels = channelsFrom(r.body);
      if (this.sess) this.saveSession({ ...this.sess, channels });
    } catch {
      /* 채널 없이 둔다 (채팅만 연결되지 않는다) */
    }
  }

  private refreshing: Promise<boolean> | null = null;
  /** 로그인 세션(쿠키)으로 새 통합 API 토큰을 받는다. 같은 계정일 때만 바꾼다. 동시에 여러 번 부르면 한 번만 묻는다 */
  private refreshToken(): Promise<boolean> {
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      try {
        const cur = this.sess;
        if (!cur?.jwt) return false;
        const r = await this.request(`${this.saved.host}${PATHS.loginSession}`, { noAuth: true });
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

  private saveSession(s: ServerSession | null) {
    this.sess = s;
    if (!s) delete this.saved.session;
    else {
      const raw = JSON.stringify(s);
      this.saved.session = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(raw).toString('base64') : Buffer.from(raw).toString('base64');
    }
    this.persist();
  }

  info(): ServerInfo {
    return { host: this.saved.host, wsBase: this.saved.wsBase, apiHost: this.saved.apiHost ?? '', apiDefault: defaultApiHost(this.saved.host), loggedIn: !!this.sess, method: this.sess?.method, linktag: this.sess?.linktag, hasToken: !!this.sess?.jwt, channels: this.sess?.channels ?? {} };
  }

  /** 서버 주소 바꾸기. 주소가 바뀌면 로그인 세션은 지운다 */
  configure(host: string, wsBase: string, apiHost?: string) {
    // 해시·토큰이 평문으로 나가지 않게 https만 받는다 (이 PC의 테스트 서버 http://127.0.0.1 등은 예외)
    const h = host.trim() ? normalizeHost(host) : DEFAULT_SERVER_HOST;
    if (!h) throw new Error('서버 주소는 https:// 주소여야 합니다.');
    const w = wsBase.trim().replace(/\/+$/, '');
    if (w && !isAllowedSocketBase(w)) throw new Error('웹소켓 주소는 wss:// 로 시작해야 합니다.');
    const api = apiHost === undefined ? undefined : apiHost.trim() ? normalizeHost(apiHost) : '';
    if (api === null) throw new Error('통합 API 주소는 https:// 주소여야 합니다.');
    const prevApi = this.apiBase();
    if (h !== this.saved.host) {
      this.logout();
      delete this.saved.wsDetected;
    }
    this.saved.host = h;
    this.saved.wsBase = w;
    if (api !== undefined) this.saved.apiHost = api;
    // 통합 API 주소만 바뀌어도 로그인 토큰을 새 주소로 그냥 보내지 않도록 로그아웃한다.
    // 화면은 새로고침하지 않으므로 강제 로그아웃으로 알려 다시 로그인하게 한다
    if (this.sess?.jwt && this.apiBase() !== prevApi) {
      this.logout();
      this.emit({ type: 'forceLogout', message: '통합 API 주소가 바뀌어 로그아웃했습니다. 다시 로그인해 주세요.' });
    }
    this.persist();
    return this.info();
  }

  // ------------------------------------------------------------------ 기록

  private record(kind: LogEntry['kind'], text: string, body?: unknown) {
    const secrets = [this.sess?.hash, this.sess?.jwt];
    let b: string | undefined;
    if (body !== undefined) {
      b = typeof body === 'string' ? body : JSON.stringify(body);
      if (b.length > 8000) b = `${b.slice(0, 8000)}…(${b.length}자 중 8000자)`;
      b = maskSecrets(b, secrets);
    }
    this.log.unshift({ at: new Date().toISOString(), kind, text: maskFields(maskSecrets(text, secrets)), body: b && maskFields(b) });
    if (this.log.length > LOG_MAX) this.log.length = LOG_MAX;
  }

  /**
   * 투네애드 서비스 약관 동의/거절 (기존 앱 mediaModule.agreeDonateAD → requestMakeArea).
   * 광고 서버 공개키로 빈 creatorHash("")를 tweetnacl box로 암호화해 Toonad-Creator 헤더에 넣고
   * PUT {광고 서버}/creator/area?agree=Y|N, Toonad-Linktag 헤더. 응답 ErrorCode 200이면 성공
   */
  async toonaAdAgree(agree: boolean): Promise<{ ok: boolean; error?: string }> {
    if (!this.sess) return { ok: false, error: '로그인이 필요합니다.' };
    const adHost = toonaAdHost(this.saved.host);
    // 15초 안에 응답이 없으면 실패로 끝낸다 (중간에 끊겨도 반드시 끝난다)
    const send = async (method: 'GET' | 'PUT', url: string, headers: Record<string, string> = {}) => {
      const req = net.request({ url, method });
      for (const [k, v] of Object.entries(headers)) req.setHeader(k, v);
      const r = await sendRequest(req, 15_000);
      return { status: r.status, text: r.body.toString('utf-8') };
    };
    try {
      const pk = await send('GET', `${adHost}/system/pubkey`);
      this.record('http', `GET ${adHost}/system/pubkey → ${pk.status}`);
      if (pk.status !== 200 || !pk.text.trim()) return { ok: false, error: `광고 서버 공개키를 받지 못했습니다 (HTTP ${pk.status})` };
      const keys = nacl.box.keyPair();
      const nonce = nacl.randomBytes(24);
      const msg = new TextEncoder().encode(JSON.stringify(''));
      const box = nacl.box(msg, nonce, new Uint8Array(Buffer.from(pk.text.trim(), 'base64')), keys.secretKey);
      const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
      const creator = Buffer.from(JSON.stringify({ MSG: b64(box), PUB: b64(keys.publicKey), NOC: b64(nonce) }), 'utf-8').toString('base64');
      const url = `${adHost}/creator/area?agree=${agree ? 'Y' : 'N'}`;
      const r = await send('PUT', url, { 'Toonad-Creator': creator, 'Toonad-Linktag': this.sess.linktag ?? '' });
      let body: unknown = r.text;
      try {
        body = JSON.parse(r.text);
      } catch {
        /* 문자열 그대로 */
      }
      this.record('http', `PUT ${url} → ${r.status}`, body);
      const code = Number((body as { ErrorCode?: unknown } | null)?.ErrorCode);
      return r.status < 400 && code === 200 ? { ok: true } : { ok: false, error: `HTTP ${r.status}${Number.isFinite(code) ? `, ErrorCode ${code}` : ''}` };
    } catch (e) {
      this.record('info', `투네애드 약관 요청 실패: ${(e as Error).message}`);
      return { ok: false, error: (e as Error).message };
    }
  }

  /** 화면 쪽에서 남기는 진단 기록 */
  note(text: string, body?: unknown) {
    this.record('info', text, body);
  }

  async exportLog(parent: BrowserWindow | null): Promise<{ ok: boolean; path?: string }> {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    const opts = { defaultPath: path.join(app.getPath('downloads'), `toona-연동기록-${stamp}.json`), filters: [{ name: 'JSON', extensions: ['json'] }] };
    const r = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return { ok: false };
    const data = {
      app: app.getVersion(),
      exportedAt: new Date().toISOString(),
      host: this.saved.host,
      wsBase: this.saved.wsBase || this.saved.wsDetected || '(자동)',
      loggedIn: !!this.sess,
      loginMethod: this.sess?.method,
      socket: this.ws ? ['연결 중', '연결됨', '끊는 중', '끊김'][this.ws.readyState] : '없음',
      entries: this.log,
    };
    fs.writeFileSync(r.filePath, JSON.stringify(data, null, 2));
    return { ok: true, path: r.filePath };
  }

  // ------------------------------------------------------------------ HTTP

  private url(p: string, vars: Record<string, string | number> = {}) {
    return this.saved.host + fillPath(p, { hash: this.sess?.hash ?? '', ...vars });
  }

  /** 통합 API 주소: 직접 지정한 값 → 운영 api.toon.at, 개발 devapi.toon.at(확인됨), 스테이징 stgapi.toon.at */
  apiBase(): string {
    if (this.saved.apiHost) return this.saved.apiHost;
    return defaultApiHost(this.saved.host);
  }

  request(
    url: string,
    o: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; form?: Record<string, unknown>; json?: unknown; headers?: Record<string, string>; binary?: boolean; noAuth?: boolean } = {},
  ): Promise<HttpResult & { buffer?: Buffer; fileName?: string }> {
    // 설정한 서버·통합 API 주소로만 보낸다
    if (!url.startsWith(`${this.saved.host}/`) && !url.startsWith(`${this.apiBase()}/`)) return Promise.reject(new Error(`허용되지 않은 주소: ${url}`));
    const method = o.method ?? (o.form || o.json !== undefined ? 'POST' : 'GET');
    const body = o.json !== undefined ? JSON.stringify(o.json) : o.form ? encodeForm(o.form) : undefined;
    return (async () => {
      let res;
      try {
        const req = net.request({ url, method, session: this.ses, useSessionCookies: true });
        req.setHeader('Content-Type', o.json !== undefined ? 'application/json; charset=UTF-8' : 'application/x-www-form-urlencoded; charset=UTF-8');
        req.setHeader('Accept', o.binary ? '*/*' : 'application/json, text/plain, */*');
        if (this.sess?.jwt && !o.noAuth) req.setHeader('Authorization', `Bearer ${this.sess.jwt}`);
        for (const [k, v] of Object.entries(o.headers ?? {})) req.setHeader(k, v);
        res = await sendRequest(req, 15_000, body);
      } catch (err) {
        this.record('http', `${method} ${url} → ${err instanceof NetTimeoutError ? '시간 초과' : `오류 ${(err as Error).message}`}`);
        throw err;
      }
      const buf = res.body;
      if (o.binary && res.status === 200) {
        const cd = String(res.headers['content-disposition'] ?? '');
        const fileName = /filename\*=UTF-8''([^;]+)/i.exec(cd)?.[1] ?? /filename="?([^";]+)"?/i.exec(cd)?.[1];
        this.record('http', `${method} ${url} → ${res.status} (파일 ${buf.length}바이트)`);
        return { status: res.status, body: null, buffer: buf, fileName: fileName ? decodeURIComponent(fileName) : undefined };
      }
      const text = buf.toString('utf-8');
      let parsed: unknown = text;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        /* HTML 등은 문자열 그대로 */
      }
      this.record('http', `${method} ${url} → ${res.status}${body ? ` (보냄: ${body.slice(0, 2000)})` : ''}`, parsed);
      return { status: res.status, body: parsed };
    })();
  }

  /** 투네이션 도메인의 텍스트 받기 (그림 후원 획 데이터 등). 쿠키·토큰은 보내지 않는다 */
  fetchText(url: string): Promise<string | null> {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return Promise.resolve(null);
    }
    const sameServer = u.origin === new URL(this.saved.host).origin;
    if (!sameServer && (u.protocol !== 'https:' || !/(^|\.)(toon\.at|toona\.xyz)$/.test(u.hostname))) return Promise.resolve(null);
    return (async () => {
      try {
        const res = await sendRequest(net.request({ url: u.toString(), method: 'GET' }), 15_000);
        this.record('http', `GET ${u.origin}${u.pathname} → ${res.status} (${res.body.length}바이트)`);
        return res.status === 200 ? res.body.toString('utf-8') : null;
      } catch {
        return null;
      }
    })();
  }

  /**
   * 범용 요청 (2단계 위젯). 경로는 정해진 접두어만 허용하고, {hash}는 로그인 세션의 해시로 채운다.
   * download가 있으면 응답을 파일로 저장한다 (저장 창).
   */
  async call(c: ServerCall, parent: BrowserWindow | null): Promise<HttpResult & { saved?: string }> {
    if (!this.sess) throw new Error('로그인이 필요합니다.');
    const base = c.base === 'api' ? this.apiBase() : this.saved.host;
    const url = base + fillPath(c.path, { hash: this.sess.hash, ...(c.vars ?? {}) });
    // 접두어는 주소를 정리한 뒤(/service/../x, %2e%2e 등을 푼 뒤)의 최종 경로로 확인한다. 실제 요청도 이 정리된 경로로 간다
    if (!isAllowedCallUrl(url, base)) throw new Error(`허용되지 않은 경로: ${c.path}`);
    // 폼 값 '{hash}'는 세션 해시로 채운다 (렌더러는 해시를 모른다)
    const form = c.form ? Object.fromEntries(Object.entries(c.form).map(([k, v]) => [k, v === '{hash}' ? this.sess!.hash : v])) : undefined;
    let r = await this.request(url, { method: c.method, form, json: c.json, binary: !!c.download });
    // 통합 API(크루 후원)의 로그인 토큰은 유효 기간이 있다. 만료(401)면 로그인 세션으로 새 토큰을 받아 한 번 더 보낸다
    // (기존 앱은 401이면 로그아웃했다. 2026-12-07 사흘 뒤 다시 켜자 '크루 후원 정보를 받지 못했습니다: HTTP 401')
    if (c.base === 'api' && isUnauthorized(r) && (await this.refreshToken())) {
      r = await this.request(url, { method: c.method, form, json: c.json, binary: !!c.download });
    }
    if (!c.download || !r.buffer) return { status: r.status, body: r.body };
    const opts = { defaultPath: path.join(app.getPath('downloads'), r.fileName ?? c.download), filters: [{ name: '파일', extensions: [path.extname(r.fileName ?? c.download).slice(1) || '*'] }] };
    const d = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts);
    if (d.canceled || !d.filePath) return { status: r.status, body: null };
    fs.writeFileSync(d.filePath, r.buffer);
    return { status: r.status, body: null, saved: d.filePath };
  }

  /** 로그인된 상태에서 데이터 받기 */
  async fetch(what: ServerFetch): Promise<HttpResult> {
    if (!this.sess && what !== 'notice') throw new Error('로그인이 필요합니다.');
    return this.request(this.url(PATHS[what]));
  }

  async command(c: ServerCommand): Promise<HttpResult> {
    if (!this.sess) throw new Error('로그인이 필요합니다.');
    switch (c.name) {
      case 'pause':
        return this.request(this.url(PATHS.switchAlert), { form: { type: c.type, on: c.on ? 1 : 0 } });
      case 'switch':
        return this.request(this.url(PATHS.switchAlert), { form: { type: c.type, on: c.on ? 1 : 0, platform_version: '' } });
      case 'volume':
        return this.request(this.url(PATHS.volumeSet), { form: { type: c.type, volume: Math.round(c.value) } });
      case 'skip':
        return this.request(this.url(c.path));
      case 'replay':
        return this.request(this.url(PATHS.replay, { hash: c.time, type: c.replayType }), { method: 'POST', form: {} });
      case 'block': {
        // 개발 서버는 block 값을 숫자(1/0)로 읽는다 ('true'를 보내면 FormatException).
        // 기존 앱은 true/false를 보냈으므로, 숫자가 거절되면 true/false로 한 번 더 보낸다
        const r = await this.request(this.url(PATHS.blockDonator, { block: c.on ? '1' : '0', acc: c.acc }));
        const bad = r.status >= 400 || (typeof r.body === 'string' && /Exception/.test(r.body));
        return bad ? this.request(this.url(PATHS.blockDonator, { block: String(c.on), acc: c.acc })) : r;
      }
    }
  }

  // ------------------------------------------------------------------ 로그인

  /** 진단용: 서버 주소에 붙는 쿠키 이름만 기록한다 (값은 남기지 않는다) */
  private async recordCookies(when: string) {
    try {
      const list = await this.ses.cookies.get({ url: this.saved.host });
      const names = [...new Set(list.map((c) => c.name))].sort();
      this.record('info', `쿠키(${when}): ${names.length ? names.join(', ') : '없음'}`);
    } catch {
      /* 기록 실패는 무시 */
    }
  }

  /** 투네이션 웹 로그인 창. 로그인이 끝나 크리에이터 페이지로 넘어가면 세션을 받아 창을 닫는다 */
  async loginWithWeb(parent: BrowserWindow | null): Promise<LoginResult> {
    if (this.loginWin && !this.loginWin.isDestroyed()) {
      this.loginWin.focus();
      return { ok: false, error: '로그인 창이 이미 열려 있습니다.' };
    }
    if (this.clearing) {
      this.record('info', '로그아웃 정리가 끝나기를 기다린 뒤 로그인 창을 엽니다');
      await this.clearing;
    }
    const host = new URL(this.saved.host);
    // 로그아웃으로 쿠키를 지운 뒤 첫 로그인은 서버 세션이 만들어지지 않는 일이 있었다 (2026-12-04 연동 기록:
    // 대시보드는 로그인된 채로 /service/login/session이 계속 {} → 같은 창에서 한 번 더 로그인하면 성공).
    // 서버 세션 쿠키가 없을 때 로그인하면 로그인 정보가 서버 세션에 묶이지 않는 것으로 보여, 로그인 전에 세션 쿠키를 먼저 받아 둔다
    await this.recordCookies('로그인 창 열기 전');
    try {
      // 서버에 닿지 않으면 로그인 창이 늦게 뜨지 않도록 3초까지만 기다린다 (접속 오류 안내는 로그인 창이 한다)
      await Promise.race([
        this.request(`${this.saved.host}${PATHS.loginSession}`, { noAuth: true }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('3초 안에 응답 없음')), 3000)),
      ]);
    } catch (e) {
      this.record('info', `로그인 전 세션 준비 실패: ${(e as Error).message}`);
    }
    await this.recordCookies('세션 준비 뒤');
    return new Promise((resolve) => {
      let done = false;
      // 세션 없이 대시보드까지 간 경우, 창을 닫지 않고 로그인 화면으로 한 번 되돌려 다시 로그인하게 한다
      let relogged = false;
      const finish = (r: LoginResult) => {
        if (done) return;
        done = true;
        this.ses.webRequest.onCompleted(null);
        if (this.loginWin && !this.loginWin.isDestroyed()) this.loginWin.close();
        this.loginWin = null;
        resolve(r);
      };
      const win = new BrowserWindow({
        width: 480,
        height: 780,
        parent: parent ?? undefined,
        title: `투네이션 로그인 (${host.host})`,
        autoHideMenuBar: true,
        webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true },
      });
      this.loginWin = win;
      // 진단용 기록: 로그인 창이 지나가는 페이지와 요청 결과 (주소는 호스트·경로만, 쿼리는 남기지 않는다)
      const wcId = win.webContents.id;
      this.ses.webRequest.onCompleted({ urls: ['*://*/*'] }, (d) => {
        if (d.webContentsId !== wcId || !['mainFrame', 'subFrame', 'xhr'].includes(d.resourceType)) return;
        let where = d.url;
        try {
          const x = new URL(d.url);
          where = `${x.host}${x.pathname}`;
        } catch {
          /* 그대로 */
        }
        this.record('info', `로그인 창 ${d.resourceType === 'mainFrame' ? '페이지' : '요청'}: ${d.method} ${where} → ${d.statusCode}`);
      });
      // SNS 로그인 팝업은 같은 세션의 새 창으로 연다
      win.webContents.setWindowOpenHandler(() => ({
        action: 'allow',
        overrideBrowserWindowOptions: { parent: win, autoHideMenuBar: true, webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true } },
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
        this.record('info', `로그인 창 이동: ${u.origin}${u.pathname}`);
        void this.recordCookies('로그인 뒤');
        // 로그인 정보를 확인하는 동안(1~2초) 크리에이터 페이지가 보이지 않게 창을 숨긴다. 확인에 실패해 창을 계속 쓸 때만 다시 보여 준다
        if (!win.isDestroyed()) win.hide();
        this.emit({ type: 'loginCheck', state: 'checking' });
        const showAgain = () => {
          if (done || win.isDestroyed()) return;
          win.show();
          this.emit({ type: 'loginCheck', state: 'waiting' });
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
          for (const wait of SESSION_RETRY_MS) {
            if (done) return;
            if (wait) await new Promise((r) => setTimeout(r, wait));
            if (done) return;
            // 새 로그인이므로 이전 세션의 토큰은 보내지 않는다 (쿠키로만 확인)
            last = await this.request(`${this.saved.host}${PATHS.loginSession}`, { noAuth: true });
            const s = parseLoginSession(last.body);
            if (s) {
              this.saveSession(s);
              this.record('info', `로그인 성공 (웹, linktag=${s.linktag ?? '-'}, ${SESSION_RETRY_MS.indexOf(wait) + 1}번째 확인)`);
              return finish({ ok: true });
            }
            // 로그인 창 페이지에서 직접 물어본다 (창이 가진 쿠키 그대로). 앱 쪽 요청과 결과가 다르면 기록에 남긴다
            const viaPage = win.isDestroyed()
              ? null
              : await win.webContents.executeJavaScript(`fetch(${JSON.stringify(PATHS.loginSession)}, { credentials: 'include' }).then((r) => r.json()).catch(() => null)`, true).catch(() => null);
            const s2 = parseLoginSession(viaPage);
            if (s2) {
              this.saveSession(s2);
              this.record('info', `로그인 성공 (웹, 로그인 창에서 확인, linktag=${s2.linktag ?? '-'}, ${SESSION_RETRY_MS.indexOf(wait) + 1}번째 확인)`);
              return finish({ ok: true });
            }
            // 해시가 없는 JSON이 와도 서버가 세션을 만드는 중일 수 있어 끝까지 다시 확인한다 (실제 개발 서버에서 간헐적으로 발생)
            this.record('info', `세션 확인 ${SESSION_RETRY_MS.indexOf(wait) + 1}/${SESSION_RETRY_MS.length}: 해시 없음 (HTTP ${last.status}, ${describeBody(last.body)})`);
          }
          const isObject = !!last?.body && typeof last.body === 'object';
          this.record('info', `세션 없음 (${u.pathname}, HTTP ${last?.status}, ${isObject ? 'JSON' : '페이지'})`);
          await this.recordCookies('세션 없음');
          // 빈 세션({})이면 이번 로그인이 서버 세션에 묶이지 않은 것. 이제는 세션 쿠키가 생겼으니 같은 창에서 한 번 더 로그인하게 한다
          const empty = isObject && !Array.isArray(last!.body) && Object.keys(last!.body as object).length === 0;
          if (empty && !relogged && !win.isDestroyed()) {
            relogged = true;
            this.record('info', '빈 세션 → 로그인 화면으로 되돌려 한 번 더 로그인 요청');
            win.webContents.once('did-finish-load', () => {
              if (win.isDestroyed()) return;
              void win.webContents
                .executeJavaScript(
                  `(() => { const d = document.createElement('div'); d.textContent = ${JSON.stringify('로그인 확인이 끝나지 않았어요. 한 번만 더 로그인해 주세요.')}; d.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:2147483647;padding:12px 16px;background:#3b82f6;color:#fff;font:600 14px/1.4 sans-serif;text-align:center;pointer-events:none'; document.body.appendChild(d); })()`,
                  true,
                )
                .catch(() => undefined);
            });
            void win.loadURL(`${this.saved.host}${PATHS.loginPage}`);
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
          this.record('info', `로그인 창 불러오기 실패: ${desc} (${hostAndPath(url)})`);
          let failed = host.host;
          try {
            failed = new URL(url).host || host.host;
          } catch {
            /* 주소를 못 읽으면 서버 주소로 안내 */
          }
          finish({ ok: false, error: `${failed}에 접속할 수 없습니다 (${desc}). ${failed === host.host ? '사내망에 연결되어 있는지 확인해 주세요.' : '인터넷 연결을 확인해 주세요.'}` });
        }
      });
      win.on('closed', () => finish({ ok: false, error: '로그인 창을 닫았습니다.' }));
      void win.loadURL(`${this.saved.host}${PATHS.loginPage}`);
    });
  }

  /** 웹 리모컨 주소로 연결: 주소의 서버로 바꾸고 해시를 세션으로 쓴다. 알림 목록을 받아 보고 맞는지 확인한다 */
  async loginWithController(input: string): Promise<LoginResult> {
    const c = parseControllerUrl(input);
    if (!c) return { ok: false, error: '웹 리모컨 주소(https://…/widget/controller/…)를 확인해 주세요.' };
    if (normalizeHost(c.host) !== c.host) return { ok: false, error: '웹 리모컨 주소는 https:// 주소여야 합니다.' };
    const prev = { saved: { ...this.saved }, sess: this.sess };
    // 확인하는 동안만 새 주소·해시를 쓴다. 기존 실시간 연결은 확인이 끝난 뒤에 끊는다
    if (c.host !== this.saved.host) {
      this.saved.host = c.host;
      delete this.saved.wsDetected;
      this.saved.wsBase = '';
    }
    this.sess = { hash: c.hash, method: 'controller' };
    try {
      const r = await this.request(this.url(PATHS.alertList));
      const ok = r.status === 200 && !!r.body && typeof r.body === 'object' && Array.isArray((r.body as { list?: unknown }).list);
      if (!ok) throw new Error(r.status === 200 ? '알림 목록을 받지 못했습니다. 주소를 확인해 주세요.' : `서버 응답 ${r.status}`);
    } catch (e) {
      // 실패하면 서버 주소·웹소켓 주소·세션을 그대로 되돌린다
      this.saved = prev.saved;
      this.sess = prev.sess;
      return { ok: false, error: `연결하지 못했습니다: ${(e as Error).message}` };
    }
    this.disconnect();
    this.saveSession({ hash: c.hash, method: 'controller' });
    this.record('info', `연결 성공 (웹 리모컨 주소, ${c.host})`);
    return { ok: true };
  }

  logout() {
    this.disconnect();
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

  // ------------------------------------------------------------------ 웹소켓

  private async socketCandidates(): Promise<string[]> {
    if (this.saved.wsBase) return [this.saved.wsBase];
    const list: string[] = [];
    if (this.saved.wsDetected) list.push(this.saved.wsDetected);
    const host = new URL(this.saved.host).host;
    // 확인된 주소: 운영 wss://ws.toon.at, 개발 서버 wss://dev.toon.at:8444 (웹 리모컨이 쓰는 주소)
    if (host === 'toon.at') list.push('wss://ws.toon.at');
    if (/^(dev\d*|stg)\.toon\.at$/.test(host)) list.push(`wss://${host}:8444`);
    // 웹 리모컨 페이지에 들어 있는 웹소켓 주소를 찾는다
    try {
      const r = await this.request(this.url(PATHS.controllerPage));
      const found = typeof r.body === 'string' ? findSocketBase(r.body) : null;
      if (found) list.push(found);
    } catch {
      /* 다음 후보 */
    }
    const sub = host.split('.')[0];
    const rest = host.split('.').slice(1).join('.');
    if (sub && rest) list.push(`wss://${sub}-ws.${rest}`, `wss://ws-${sub}.${rest}`, `wss://${sub}ws.${rest}`, `wss://ws.${host}`, `wss://${host}`);
    return [...new Set(list)];
  }

  async connect() {
    if (!this.sess) return;
    // 이전 연결(연결 중인 것 포함)이 남아 있으면 닫고 새로 연결한다
    const gen = this.stopSocket();
    this.socketWanted = true;
    const candidates = await this.socketCandidates();
    for (const base of candidates) {
      // 주소를 찾는 동안 끊기·로그아웃·다른 연결이 시작됐으면 이 시도는 그만둔다
      if (gen !== this.socketGen || !this.socketWanted) return;
      const ok = await this.open(base, gen);
      if (ok) {
        if (!this.saved.wsBase && this.saved.wsDetected !== base) {
          this.saved.wsDetected = base;
          this.persist();
        }
        return;
      }
    }
    if (gen !== this.socketGen || !this.socketWanted) return;
    this.emit({ type: 'socket', state: 'closed', message: `실시간 연결 주소를 찾지 못했습니다 (시도: ${candidates.join(', ')}). 설정에서 웹소켓 주소를 직접 입력할 수 있습니다.` });
    this.retryTimer = setTimeout(() => void this.connect(), RECONNECT_MS * 3);
  }

  private open(base: string, gen: number): Promise<boolean> {
    return new Promise((resolve) => {
      if (!this.sess || gen !== this.socketGen) return resolve(false);
      const url = socketUrl(base, this.sess.hash);
      this.emit({ type: 'socket', state: 'connecting', url: base });
      this.record('ws', `연결 시도 ${base}/…`);
      const ws = new WebSocket(url, { headers: { Origin: this.saved.host }, handshakeTimeout: 6000 });
      const stale = () => gen !== this.socketGen;
      const settle = (ok: boolean) => {
        if (this.pending?.ws === ws) this.pending = null;
        resolve(ok);
      };
      this.pending = { ws, done: settle };
      let opened = false;
      ws.on('open', () => {
        // 연결되는 사이에 끊기·새 연결이 있었으면 이 소켓은 버린다
        if (stale()) {
          dropSocket(ws);
          return settle(false);
        }
        opened = true;
        this.ws = ws;
        this.missedPongs = 0;
        this.record('ws', `연결됨 ${base}`);
        this.emit({ type: 'socket', state: 'open', url: base });
        clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          if (++this.missedPongs > 3) {
            this.record('ws', '#pong 응답 없음 → 다시 연결');
            ws.terminate();
            return;
          }
          ws.send('#ping');
        }, PING_MS);
        settle(true);
      });
      ws.on('message', (raw) => {
        if (stale()) return;
        const text = raw.toString();
        if (text === '#pong') {
          this.missedPongs = 0;
          return;
        }
        let data: unknown = text;
        try {
          data = JSON.parse(text);
        } catch {
          /* 문자열 그대로 */
        }
        this.record('ws', '받음', data);
        this.emit({ type: 'message', data });
      });
      ws.on('close', (code, reason) => {
        if (stale()) return settle(false);
        clearInterval(this.pingTimer);
        if (this.ws === ws) this.ws = null;
        this.record('ws', `닫힘 code=${code} ${reason.toString()}`);
        if (!opened) return settle(false);
        if (CLOSE_REASON[code]) {
          this.socketWanted = false;
          this.saveSession(null);
          this.onLogout();
          this.emit({ type: 'forceLogout', message: CLOSE_REASON[code] });
          return;
        }
        if (!this.socketWanted) return;
        this.emit({ type: 'socket', state: 'closed', message: '연결이 끊겼습니다. 10초 뒤 다시 연결합니다.' });
        this.retryTimer = setTimeout(() => void this.connect(), RECONNECT_MS);
      });
      ws.on('error', (err) => {
        this.record('ws', `오류 ${err.message}`);
        if (!opened) {
          dropSocket(ws);
          settle(false);
        }
      });
    });
  }

  /** 지금 연결과 연결 중인 시도를 모두 멈추고 새 세대 번호를 돌려준다 */
  private stopSocket(): number {
    this.socketGen++;
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    if (this.ws) dropSocket(this.ws);
    this.ws = null;
    const p = this.pending;
    this.pending = null;
    if (p) {
      dropSocket(p.ws);
      p.done(false);
    }
    return this.socketGen;
  }

  disconnect() {
    this.socketWanted = false;
    this.stopSocket();
  }
}

/** 로그인 응답의 해시·토큰, 주소 속 API 키·컨트롤러 해시를 가린다 (세션을 받기 전 기록에도 적용) */
function maskFields(text: string): string {
  return text
    .replace(/("(?:hash|toonnation_api_jwt|accessToken|access_token|token|jwt|itoken)"\s*:\s*")([^"]{0,3})[^"]*"/g, '$1$2…(가림)"')
    .replace(/(streamingapp\/v3\/|widget\/controller\/|widget\/alertbox\/)([^/?\s"]{0,3})[^/?\s"]*/g, '$1$2…(가림)');
}

/** 범용 요청(call)이 쓸 수 있는 경로 */
const CALL_PREFIXES = ['/streamer/', '/service/', '/dapi/', '/crewdonation/', '/integration/'];

/** 투네애드(광고) 서버: 운영 ad.toon.at, 개발 devad.toon.at(개발 크리에이터 페이지가 쓰는 주소), 그 밖의 서버는 앞에 ad를 붙여 추정 */
export function toonaAdHost(host: string): string {
  const u = new URL(host);
  if (u.host === 'toon.at' || u.host === 'www.toon.at') return 'https://ad.toon.at';
  const m = /^([a-z]+)\.toon\.at$/.exec(u.host);
  if (m) return `https://${m[1]}ad.toon.at`;
  return `${u.protocol}//${u.host}`;
}

export function defaultApiHost(host: string): string {
  const h = new URL(host).host;
  if (h === 'toon.at' || h === 'www.toon.at') return 'https://api.toon.at';
  if (/^stg\.toon\.at$/.test(h)) return 'https://stgapi.toon.at';
  // 개발 서버: 크리에이터 페이지(dev.toon.at)의 크루 후원 요청에서 확인 (2026-12-04)
  if (/^dev\d*\.toon\.at$/.test(h)) return 'https://devapi.toon.at';
  return host;
}

/** qs.stringify(기존 앱이 쓰던 방식)와 같은 폼 인코딩: 배열·객체는 a[0]=x, a[b]=y */
export function encodeForm(obj: Record<string, unknown>): string {
  const out: string[] = [];
  const walk = (key: string, v: unknown) => {
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) return v.forEach((x, i) => walk(`${key}[${i}]`, x));
    if (typeof v === 'object') return Object.entries(v as Record<string, unknown>).forEach(([k, x]) => walk(`${key}[${k}]`, x));
    out.push(`${encodeURIComponent(key)}=${encodeURIComponent(typeof v === 'boolean' ? String(v) : String(v))}`);
  };
  Object.entries(obj).forEach(([k, v]) => walk(k, v));
  return out.join('&');
}

/** 이 PC 안의 주소 (테스트용 가짜 서버). 여기만 http·ws를 허용한다 */
const isLoopback = (hostname: string) => hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';

/** 서버 주소를 https://호스트 꼴로 정리한다. https가 아니면(이 PC의 http는 예외) null */
export function normalizeHost(input: string): string | null {
  const s = input.trim();
  // 다른 프로토콜(ftp:// 등)은 https://를 붙여 엉뚱한 호스트로 읽히지 않게 바로 거절한다
  if (!s || (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) && !/^https?:\/\//i.test(s))) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLoopback(u.hostname))) return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

/** 직접 지정한 웹소켓 주소: wss만 (이 PC의 ws는 예외) */
export function isAllowedSocketBase(input: string): boolean {
  try {
    const u = new URL(input);
    return u.protocol === 'wss:' || (u.protocol === 'ws:' && isLoopback(u.hostname));
  } catch {
    return false;
  }
}

/** 범용 요청 주소가 정해진 서버의 허용된 경로인지 (주소를 정리한 최종 경로로 확인) */
export function isAllowedCallUrl(url: string, base: string): boolean {
  try {
    const u = new URL(url);
    return u.origin === new URL(base).origin && CALL_PREFIXES.some((p) => u.pathname.startsWith(p));
  } catch {
    return false;
  }
}

/** 기록용 주소: 호스트와 경로만 (쿼리·해시는 버린다) */
function hostAndPath(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}`;
  } catch {
    return '(주소 읽기 실패)';
  }
}

/** 인증 만료: HTTP 401 또는 통합 API 봉투의 statusCode 401 */
function isUnauthorized(r: HttpResult): boolean {
  if (r.status === 401) return true;
  const b = r.body as { statusCode?: unknown } | null;
  return !!b && typeof b === 'object' && Number(b.statusCode) === 401;
}
