// 실시간 연결 (투네이션 웹소켓) — 후원 알림과 다른 기기의 리모컨 변경을 받는다.
// ToonaServer.connect()/disconnect()가 이 클래스를 쓴다. 받은 메시지는 그대로 화면(serverBackend)에 넘긴다.
//
//  - 주소: wss://…/base64({auth: 알림창 해시, service: "alertcontroller"}) (socketUrl)
//  - 12초마다 '#ping'을 보내고 '#pong'을 기다린다. 4번 연달아 답이 없으면 끊고 다시 연결한다
//  - 끊기면 10초 뒤 다시 연결한다. 종료 코드 4001·4002·4003(다른 곳 로그아웃·탈퇴·SNS 해제)이면 강제 로그아웃
//  - 웹소켓 주소를 모르면 후보를 차례로 시도한다 (socketCandidates). 성공한 주소는 저장해 다음에 먼저 쓴다
//
// ── 세대 번호(gen)가 왜 필요한가 ──────────────────────────────────────────────
// 연결은 비동기라 '끊기'나 '새 연결'을 누른 뒤에도 이전 시도의 소켓이 늦게 열릴 수 있다.
// 그대로 두면 이전 계정의 소켓이 살아나 메시지를 보내거나, 두 소켓이 동시에 다시 연결을 예약한다.
// 그래서 끊기·새 연결 때마다 gen을 올리고, 각 시도는 시작할 때의 gen을 들고 다니다가
// 지금 gen과 다르면(=낡은 시도면) 소켓을 조용히 버리고 아무것도 하지 않는다.
import WebSocket from 'ws';
import { CLOSE_REASON, findSocketBase, socketUrl, type ServerEvent } from '../../src/api/toonaServer';
import type { LogKind } from './activityLog';
import { guessedSocketBases, knownSocketBases } from './endpoints';
import { dropSocket } from '../netUtil';

const PING_MS = 12_000;
const RECONNECT_MS = 10_000;
/** 이만큼 연달아 #pong이 없으면 끊긴 것으로 본다 */
const MAX_MISSED_PONGS = 3;

/** ToonaServer가 넘겨주는 것들 (세션·설정은 바뀔 수 있어 값 대신 함수로 받는다) */
export interface RealtimeDeps {
  /** 지금 로그인 세션의 알림창 해시 (로그아웃이면 undefined) */
  hash(): string | undefined;
  /** 서버 주소 (https://dev.toon.at 꼴) */
  host(): string;
  /** 설정에서 직접 입력한 웹소켓 주소 (비면 자동으로 찾는다) */
  manualBase(): string;
  /** 예전에 자동으로 찾아 성공했던 주소 */
  detectedBase(): string | undefined;
  /** 자동으로 찾은 주소로 연결에 성공했을 때 (저장해 둔다) */
  rememberDetected(base: string): void;
  /** 웹 리모컨 페이지 HTML (그 안의 wss:// 주소를 찾는다). 못 받으면 null */
  controllerPage(): Promise<string | null>;
  emit(ev: ServerEvent): void;
  record(kind: LogKind, text: string, body?: unknown): void;
  /** 서버가 종료 코드로 로그아웃시켰을 때 (세션을 지우고 화면을 로그인으로) */
  forcedLogout(message: string): void;
}

export class RealtimeSocket {
  private ws: WebSocket | null = null;
  /** 연결 중(아직 열리지 않은) 소켓과 그 시도를 끝내는 함수. 끊기·로그아웃 때 함께 멈춘다 */
  private pending: { ws: WebSocket; done: (ok: boolean) => void } | null = null;
  /** 실시간 연결 세대 (머리말 설명 참고) */
  private gen = 0;
  private pingTimer: NodeJS.Timeout | undefined;
  private retryTimer: NodeJS.Timeout | undefined;
  private missedPongs = 0;
  /** 연결을 원하는 상태인지. 끊기·로그아웃이면 false라 끊겨도 다시 연결하지 않는다 */
  private wanted = false;

  constructor(private deps: RealtimeDeps) {}

  /** 연동 기록용 상태 이름 */
  stateLabel(): string {
    return this.ws ? ['연결 중', '연결됨', '끊는 중', '끊김'][this.ws.readyState] : '없음';
  }

  async connect() {
    if (!this.deps.hash()) return;
    // 이전 연결(연결 중인 것 포함)이 남아 있으면 닫고 새로 연결한다
    const gen = this.stop();
    this.wanted = true;
    const candidates = await this.socketCandidates();
    for (const base of candidates) {
      // 주소를 찾는 동안 끊기·로그아웃·다른 연결이 시작됐으면 이 시도는 그만둔다
      if (gen !== this.gen || !this.wanted) return;
      if (await this.open(base, gen)) {
        if (!this.deps.manualBase()) this.deps.rememberDetected(base);
        return;
      }
    }
    if (gen !== this.gen || !this.wanted) return;
    this.deps.emit({ type: 'socket', state: 'closed', message: `실시간 연결 주소를 찾지 못했습니다 (시도: ${candidates.join(', ')}). 설정에서 웹소켓 주소를 직접 입력할 수 있습니다.` });
    this.retryTimer = setTimeout(() => void this.connect(), RECONNECT_MS * 3);
  }

  disconnect() {
    this.wanted = false;
    this.stop();
  }

  /**
   * 시도할 웹소켓 주소 순서: 직접 입력한 주소(그것만) → 예전에 성공한 주소 → 확인된 주소(endpoints.ts)
   * → 웹 리모컨 페이지에 들어 있는 주소 → 추정 주소
   */
  private async socketCandidates(): Promise<string[]> {
    const manual = this.deps.manualBase();
    if (manual) return [manual];
    const list: string[] = [];
    const detected = this.deps.detectedBase();
    if (detected) list.push(detected);
    const host = new URL(this.deps.host()).host;
    list.push(...knownSocketBases(host));
    const html = await this.deps.controllerPage();
    const found = html ? findSocketBase(html) : null;
    if (found) list.push(found);
    list.push(...guessedSocketBases(host));
    return [...new Set(list)];
  }

  /** 주소 하나로 연결해 본다. 열리면 true, 실패·낡은 시도면 false */
  private open(base: string, gen: number): Promise<boolean> {
    return new Promise((resolve) => {
      const hash = this.deps.hash();
      if (!hash || gen !== this.gen) return resolve(false);
      const { emit, record } = this.deps;
      emit({ type: 'socket', state: 'connecting', url: base });
      record('ws', `연결 시도 ${base}/…`);
      const ws = new WebSocket(socketUrl(base, hash), { headers: { Origin: this.deps.host() }, handshakeTimeout: 6000 });
      const stale = () => gen !== this.gen;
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
        record('ws', `연결됨 ${base}`);
        emit({ type: 'socket', state: 'open', url: base });
        clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          if (++this.missedPongs > MAX_MISSED_PONGS) {
            record('ws', '#pong 응답 없음 → 다시 연결');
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
        record('ws', '받음', data);
        emit({ type: 'message', data });
      });
      ws.on('close', (code, reason) => {
        if (stale()) return settle(false);
        clearInterval(this.pingTimer);
        if (this.ws === ws) this.ws = null;
        record('ws', `닫힘 code=${code} ${reason.toString()}`);
        if (!opened) return settle(false);
        if (CLOSE_REASON[code]) {
          this.wanted = false;
          this.deps.forcedLogout(CLOSE_REASON[code]);
          return;
        }
        if (!this.wanted) return;
        emit({ type: 'socket', state: 'closed', message: '연결이 끊겼습니다. 10초 뒤 다시 연결합니다.' });
        this.retryTimer = setTimeout(() => void this.connect(), RECONNECT_MS);
      });
      ws.on('error', (err) => {
        record('ws', `오류 ${err.message}`);
        if (!opened) {
          dropSocket(ws);
          settle(false);
        }
      });
    });
  }

  /** 지금 연결과 연결 중인 시도를 모두 멈추고 새 세대 번호를 돌려준다 */
  private stop(): number {
    this.gen++;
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
    return this.gen;
  }
}
