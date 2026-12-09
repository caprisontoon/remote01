// 알림창 URL로 실시간 후원 받기 (설치형 메인 프로세스, 목업 모드의 설정 > 투네이션 연동).
// 로그인 없이 크리에이터의 통합 알림창 주소(키)만으로 운영 서버의 후원 알림을 받는다. 서버 로그인 연동(server/)과는 따로 동작한다.
//  1. 알림창 페이지(https://toon.at/widget/alertbox/<키>)에서 "payload" 값을 읽는다
//  2. wss://ws.toon.at/<payload>로 웹소켓을 연다 (12초마다 ping, 끊기면 10초 뒤 다시)
// 브라우저 CORS 제약이 없는 메인 프로세스에서 한다. main.ts가 toonation:* IPC로 연결한다. 메시지 해석은 src/api/toonation.ts.
import WebSocket from 'ws';
import { PING_INTERVAL_MS, RECONNECT_MS, extractAlertboxKey, parsePayload, toDonation, type LiveStatus } from '../src/api/toonation';
import type { Donation } from '../src/types';
import { dropSocket } from './netUtil';
import { ALERTBOX_FEED } from './server/endpoints';

const PAGE_BASE = ALERTBOX_FEED.pageBase;
const WS_BASE = ALERTBOX_FEED.socketBase;

type OpenResult = { ok: true } | { ok: false; error: string };

export class ToonationFeed {
  private ws: WebSocket | null = null;
  private ping: NodeJS.Timeout | undefined;
  private retry: NodeJS.Timeout | undefined;
  private key: string | null = null;
  private received = 0;
  private stopped = true;
  /** 연결 세대. 끊기·새 연결마다 올려, 페이지를 받는 동안 시작된 이전 시도가 소켓을 열지 못하게 한다 (server/realtime.ts 머리말 참고) */
  private gen = 0;
  /** 아직 열리지 않은 소켓의 연결 시도를 끝내는 함수 (끊으면 기다리던 connect도 끝난다) */
  private pendingDone: ((r: OpenResult) => void) | null = null;

  constructor(
    private onStatus: (s: LiveStatus) => void,
    private onDonation: (d: Donation) => void,
    private onRaw: (msg: unknown) => void,
  ) {}

  async connect(input: string): Promise<OpenResult> {
    const key = extractAlertboxKey(input);
    if (!key) return { ok: false, error: '알림창 URL(https://toon.at/widget/alertbox/…) 또는 키를 확인해 주세요.' };
    this.disconnect();
    this.key = key;
    this.stopped = false;
    this.received = 0;
    return this.open(this.gen);
  }

  disconnect() {
    this.gen++;
    this.stopped = true;
    clearInterval(this.ping);
    clearTimeout(this.retry);
    // 연결 중인 소켓도 오류 없이 버린다
    if (this.ws) dropSocket(this.ws);
    this.ws = null;
    const done = this.pendingDone;
    this.pendingDone = null;
    done?.({ ok: false, error: '연결이 중지되었습니다.' });
    this.onStatus({ state: 'off' });
  }

  private scheduleRetry(message: string, gen: number) {
    if (this.stopped || gen !== this.gen) return;
    this.onStatus({ state: 'error', message, retrying: true });
    clearTimeout(this.retry);
    this.retry = setTimeout(() => void this.open(gen), RECONNECT_MS);
  }

  private async open(gen: number): Promise<OpenResult> {
    const stale = () => gen !== this.gen || this.stopped;
    if (!this.key || stale()) return { ok: false, error: '연결이 중지되었습니다.' };
    this.onStatus({ state: 'connecting' });
    let payload: string | null = null;
    try {
      // 응답이 없는 서버에 걸려 연결 시도가 끝나지 않는 일이 없도록 15초까지만 기다린다
      const res = await fetch(PAGE_BASE + this.key, { headers: { 'User-Agent': 'Mozilla/5.0 TOONA-Remocon' }, signal: AbortSignal.timeout(15_000) });
      if (stale()) return { ok: false, error: '연결이 중지되었습니다.' };
      if (res.status === 404) {
        // 키가 틀린 경우: 재시도해도 소용없으므로 멈춘다
        const message = '알림창을 찾을 수 없습니다. 알림창 URL(키)을 다시 확인해 주세요.';
        this.stopped = true;
        this.onStatus({ state: 'error', message, retrying: false });
        return { ok: false, error: message };
      }
      if (!res.ok) throw new Error(`알림창 페이지 응답 ${res.status}`);
      payload = parsePayload(await res.text());
    } catch (e) {
      if (stale()) return { ok: false, error: '연결이 중지되었습니다.' };
      const message = `알림창 페이지를 불러오지 못했습니다: ${(e as Error).message}`;
      this.scheduleRetry(message, gen);
      return { ok: false, error: message };
    }
    // 페이지를 받는 동안 끊기·새 연결이 있었으면 소켓을 열지 않는다
    if (stale()) return { ok: false, error: '연결이 중지되었습니다.' };
    if (!payload) {
      const message = '알림창 페이지에서 연결 정보(payload)를 찾지 못했습니다. 키가 맞는지 확인해 주세요.';
      this.stopped = true;
      this.onStatus({ state: 'error', message, retrying: false });
      return { ok: false, error: message };
    }

    return new Promise((resolve) => {
      const ws = new WebSocket(WS_BASE + payload, { headers: { Origin: ALERTBOX_FEED.origin } });
      this.ws = ws;
      let settled = false;
      const settle = (r: OpenResult) => {
        if (this.pendingDone === settle) this.pendingDone = null;
        if (settled) return;
        settled = true;
        resolve(r);
      };
      this.pendingDone = settle;
      ws.on('open', () => {
        if (stale()) {
          dropSocket(ws);
          return settle({ ok: false, error: '연결이 중지되었습니다.' });
        }
        settle({ ok: true });
        this.onStatus({ state: 'connected', since: Date.now(), received: this.received });
        clearInterval(this.ping);
        this.ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.ping('#ping'), PING_INTERVAL_MS);
      });
      ws.on('message', (data) => {
        if (stale()) return;
        let msg: unknown;
        try {
          msg = JSON.parse(data.toString());
        } catch {
          return;
        }
        this.onRaw(msg);
        const d = toDonation(msg as { code?: number; content?: Record<string, unknown> });
        if (d) {
          this.received++;
          this.onDonation(d);
          this.onStatus({ state: 'connected', since: Date.now(), received: this.received });
        }
      });
      ws.on('close', () => {
        settle({ ok: false, error: '웹소켓 연결이 거부되었습니다.' });
        if (stale()) return;
        clearInterval(this.ping);
        if (this.ws === ws) this.ws = null;
        this.scheduleRetry('연결이 끊겼습니다. 10초 뒤 다시 연결합니다.', gen);
      });
      ws.on('error', (err) => settle({ ok: false, error: `웹소켓 오류: ${err.message}` }));
    });
  }
}
