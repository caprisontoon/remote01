// 실제 방송 채팅 수신 (설치형 메인 프로세스).
// 기존 설치형 리모컨은 채팅을 받지 않으므로, 크리에이터의 연결 계정 채널에 읽기 전용으로 직접 붙는다.
//  - 트위치: 공개 IRC wss://irc-ws.chat.twitch.tv:443 에 익명(justinfan) 접속
//  - 치지직: 방송 상태로 chatChannelId → 접속 토큰 → wss://kr-ss1.chat.naver.com/chat (READ)
// 끊기면 10초 뒤 다시 붙는다. 메시지 해석은 src/chat/platforms.ts.
// 화면이 server:chatStart(채널)로 켜고, main.ts가 받은 메시지를 server:event({type:'chat'})로 보낸다.
// generation(세대): stop()이나 새 start() 뒤에 이전 연결의 늦은 재연결이 끼어들지 않게 한다 (server/realtime.ts 머리말 참고).
import { net } from 'electron';
import WebSocket from 'ws';
import { chzzkToChat, parseIrc, twitchToChat } from '../src/chat/platforms';
import type { ChatMsg } from '../src/chat/engine';
import { dropSocket, sendRequest } from './netUtil';

export type ChatStatus = { platform: 'twitch' | 'chzzk'; state: 'connecting' | 'open' | 'error'; message?: string };

const RETRY_MS = 10_000;
// 테스트용 주소 바꾸기 (로컬 가짜 서버로 검증할 때만)
const TWITCH_IRC = process.env.TOONA_TWITCH_IRC ?? 'wss://irc-ws.chat.twitch.tv:443';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';

/** 실패(끊김·시간 초과·JSON 아님)는 모두 null. 어떤 경우에도 10초 안에 끝난다 */
async function getJson(url: string): Promise<Record<string, unknown> | null> {
  try {
    const req = net.request({ url, method: 'GET' });
    req.setHeader('User-Agent', UA);
    req.setHeader('Accept', 'application/json');
    const res = await sendRequest(req, 10_000);
    return JSON.parse(res.body.toString('utf-8'));
  } catch {
    return null;
  }
}

export class ChatHub {
  /** 지금 살아 있는 소켓·타이머만 담는다 (닫히거나 실행되면 뺀다. 다시 연결할 때마다 쌓이지 않게) */
  private sockets = new Set<WebSocket>();
  private timers = new Set<NodeJS.Timeout>();
  private generation = 0;

  constructor(
    private onMessage: (m: ChatMsg) => void,
    private onStatus: (s: ChatStatus) => void,
    private log: (text: string) => void,
  ) {}

  start(channels: { twitch?: string; chzzk?: string }) {
    this.stop();
    const gen = ++this.generation;
    if (channels.twitch) this.twitch(channels.twitch, gen);
    if (channels.chzzk) void this.chzzk(channels.chzzk, gen);
  }

  stop() {
    this.generation++;
    this.timers.forEach(clearTimeout);
    this.timers.forEach(clearInterval);
    this.timers.clear();
    // 연결 중인 소켓도 오류 없이 버린다
    this.sockets.forEach(dropSocket);
    this.sockets.clear();
  }

  private later(gen: number, ms: number, fn: () => void) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (gen === this.generation) fn();
    }, ms);
    this.timers.add(t);
  }

  private retry(gen: number, fn: () => void) {
    this.later(gen, RETRY_MS, fn);
  }

  // ------------------------------------------------------------------ 트위치

  private twitch(channel: string, gen: number) {
    const chan = channel.toLowerCase().replace(/^#/, '');
    this.onStatus({ platform: 'twitch', state: 'connecting' });
    const ws = new WebSocket(TWITCH_IRC);
    this.sockets.add(ws);
    ws.on('open', () => {
      ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      ws.send('PASS SCHMOOPIIE');
      ws.send(`NICK justinfan${10000 + Math.floor(Math.random() * 80000)}`);
      ws.send(`JOIN #${chan}`);
    });
    ws.on('message', (raw) => {
      for (const line of raw.toString().split('\n')) {
        const l = parseIrc(line);
        if (!l) continue;
        if (l.command === 'PING') ws.send(`PONG :${l.params[0] ?? 'tmi.twitch.tv'}`);
        else if (l.command === '366' || l.command === 'ROOMSTATE') this.onStatus({ platform: 'twitch', state: 'open' });
        else if (l.command === 'RECONNECT') ws.terminate();
        else {
          const m = twitchToChat(l);
          if (m) this.onMessage(m);
        }
      }
    });
    ws.on('close', () => {
      this.sockets.delete(ws);
      if (gen !== this.generation) return;
      this.onStatus({ platform: 'twitch', state: 'error', message: '트위치 채팅 연결이 끊겼습니다. 10초 뒤 다시 연결합니다.' });
      this.retry(gen, () => this.twitch(channel, gen));
    });
    ws.on('error', (e) => this.log(`트위치 채팅 오류: ${e.message}`));
  }

  // ------------------------------------------------------------------ 치지직

  private async chzzk(channelId: string, gen: number) {
    this.onStatus({ platform: 'chzzk', state: 'connecting' });
    const status = await getJson(`https://api.chzzk.naver.com/polling/v2/channels/${encodeURIComponent(channelId)}/live-status`);
    const cid = (status?.content as { chatChannelId?: string } | undefined)?.chatChannelId;
    if (gen !== this.generation) return;
    if (!cid) {
      this.onStatus({ platform: 'chzzk', state: 'error', message: '치지직 채팅 채널을 찾지 못했습니다 (방송 기록이 없거나 접속 불가). 1분 뒤 다시 시도합니다.' });
      this.later(gen, 60_000, () => void this.chzzk(channelId, gen));
      return;
    }
    const tok = await getJson(`https://comm-api.game.naver.com/nng_main/v1/chats/access-token?channelId=${encodeURIComponent(cid)}&chatType=STREAMING`);
    const accTkn = (tok?.content as { accessToken?: string } | undefined)?.accessToken;
    if (gen !== this.generation) return;
    if (!accTkn) {
      this.onStatus({ platform: 'chzzk', state: 'error', message: '치지직 채팅 접속 토큰을 받지 못했습니다. 10초 뒤 다시 시도합니다.' });
      return this.retry(gen, () => void this.chzzk(channelId, gen));
    }
    const ws = new WebSocket(`wss://kr-ss${1 + (cid.charCodeAt(0) % 10)}.chat.naver.com/chat`, { headers: { 'User-Agent': UA, Origin: 'https://chzzk.naver.com' } });
    this.sockets.add(ws);
    let ping: NodeJS.Timeout | undefined;
    ws.on('open', () => {
      ws.send(JSON.stringify({ ver: '2', cmd: 100, svcid: 'game', cid, bdy: { uid: null, devType: 2001, accTkn, auth: 'READ' }, tid: 1 }));
      ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ ver: '2', cmd: 0 })), 20_000);
      this.timers.add(ping);
    });
    ws.on('message', (raw) => {
      let m: { cmd?: number; bdy?: unknown; retCode?: number; sid?: string };
      try {
        m = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (m.cmd === 0) return ws.send(JSON.stringify({ ver: '2', cmd: 10000 }));
      if (m.cmd === 10100) return this.onStatus({ platform: 'chzzk', state: 'open' });
      if (m.cmd === 93101 || m.cmd === 93102) {
        for (const item of Array.isArray(m.bdy) ? m.bdy : []) {
          const c = chzzkToChat(item as Record<string, unknown>);
          if (c) this.onMessage(c);
        }
      }
    });
    ws.on('close', () => {
      clearInterval(ping);
      if (ping) this.timers.delete(ping);
      this.sockets.delete(ws);
      if (gen !== this.generation) return;
      this.onStatus({ platform: 'chzzk', state: 'error', message: '치지직 채팅 연결이 끊겼습니다. 10초 뒤 다시 연결합니다.' });
      this.retry(gen, () => void this.chzzk(channelId, gen));
    });
    ws.on('error', (e) => this.log(`치지직 채팅 오류: ${e.message}`));
  }
}
