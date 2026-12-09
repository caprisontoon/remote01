// 서버 모드: 실시간 이벤트 길잡이 (Realtime).
//
// 설치형 메인 프로세스가 보내는 이벤트(웹소켓 패킷, 채팅, 통합 알림창 상태, 강제 로그아웃)를 받아
// 알맞은 기능 모듈로 보낸다. 웹소켓 패킷은 모양이 겹치는 것이 있어 "위에서부터 처음 맞는 곳" 하나로만 보낸다.
// 그래서 줄 순서가 곧 규칙이다: 순서를 바꾸거나 새 줄을 넣을 때는 위·아래 줄과 조건이 겹치지 않는지 확인한다.
// 어느 기능에도 해당하지 않는 알림 패킷은 후원으로 읽어 리스트에 넣는다 (onDonation).
// 쓰는 곳: serverBackend.ts (boot에서 srv.onEvent에 연결)
import type { Donation } from '../../types';
import { socketToDonation, type ServerEvent } from '../toonaServer';
import type { ServerContext, ServerFeature } from './context';
import type { Ads } from './ads';
import type { LiveChat } from './chat';
import type { Controls } from './controls';
import type { Crew } from './crew';
import type { Draws } from './draw';
import type { Games } from './games';
import type { Pending } from './pending';
import type { AlertboxSync } from './playing';
import type { Votes } from './vote';
import type { Wallpaper } from './wallpaper';

/** 이벤트를 받아 줄 기능 모듈과 백엔드 동작 */
export interface RealtimeTargets {
  ads: Ads;
  chat: LiveChat;
  controls: Controls;
  crew: Crew;
  draw: Draws;
  games: Games;
  pending: Pending;
  playing: AlertboxSync;
  vote: Votes;
  wallpaper: Wallpaper;
  /** 강제 로그아웃 (다른 곳에서 로그아웃·탈퇴 등) */
  leave(message: string): void;
  /** 알림 목록·설정을 다시 받는다 */
  reload(): Promise<void>;
}

type SocketEvent = Extract<ServerEvent, { type: 'socket' }>;

export class Realtime implements ServerFeature {
  /** 이번 로그인에서 실시간으로 받은 후원 수 (연결 상태 표시) */
  private received = 0;

  constructor(
    private ctx: ServerContext,
    private to: RealtimeTargets,
  ) {}

  onLeave() {
    this.received = 0;
  }

  handle(ev: ServerEvent) {
    const { ctx, to } = this;
    if (ev.type === 'forceLogout') return to.leave(ev.message);
    if (ev.type === 'alertboxPlaying') return to.playing.onPlaying(ev.playing);
    if (ev.type === 'alertboxState') return void ctx.set({ alertbox: ev.state });
    if (ev.type === 'chat') return to.chat.onMessage(ev.msg);
    if (ev.type === 'chatStatus') return to.chat.onStatus(ev.status);
    if (ev.type === 'socket') return this.onSocket(ev);
    if (ev.type !== 'message') return;
    this.onMessage(ev.data);
  }

  /** 웹소켓 연결 상태 → 실시간 연결 표시 */
  private onSocket(ev: SocketEvent) {
    const { ctx } = this;
    if (ev.state === 'open') ctx.set({ live: { state: 'connected', since: Date.now(), received: this.received } });
    else if (ev.state === 'connecting') ctx.set({ live: { state: 'connecting' } });
    else ctx.set({ live: { state: 'error', message: ev.message ?? '연결이 끊겼습니다.', retrying: true } });
  }

  /** 웹소켓 패킷 하나 → 처음 맞는 기능 하나로 */
  private onMessage(msg: unknown) {
    const { to } = this;
    if (!msg || typeof msg !== 'object') return;
    const m = msg as Record<string, unknown>;
    // 다른 기기가 영상·그림을 수락(1)·거절(2)함: payload = 그 후원의 시각
    if ('remote_sync' in m) return m.payload ? to.pending.onRemoteDecision(String(m.payload)) : void to.reload();
    if ('voting' in m) return to.vote.onPacket(m.data);
    if (m.eventType === 'CREW_CONF' && m.payload && typeof m.payload === 'object') return to.crew.onConf(m.payload as Record<string, unknown>);
    if ('info' in m && m.info && typeof m.info === 'object') return to.pending.onQuest(m.info as Record<string, unknown>);
    const content = (m.content && typeof m.content === 'object' ? m.content : null) as Record<string, unknown> | null;
    if (content?.luckybox && typeof content.luckybox === 'object') return to.pending.onLucky(content.luckybox as Record<string, unknown>);
    if (content?.playbox && typeof content.playbox === 'object') return to.pending.onPlay(Number(m.code), m);
    if (content?.game && typeof content.game === 'object') return to.games.onSocket(content);
    const code = Number(m.code);
    // 새 뽑기: 뽑기 기록을 다시 받는다
    if (code === 403) return void to.draw.load();
    if (code === 480) return to.wallpaper.onConf(m);
    if (code === 475 && content?.toonad) return to.ads.onPacket(content.toonad as Record<string, unknown>, false);
    if (code === 463 && content?.toonad) return to.ads.onPacket(content.toonad as Record<string, unknown>, true);
    if (code === 474 && content?.hash) return to.ads.remove(String(content.hash));
    if ('remote' in m) return to.controls.onRemote(m);
    if (Number(m.code_ex) === 701) return void to.draw.load();
    this.onDonation(m, content);
  }

  /** 알림 패킷 → 후원 (크루 후원 표시, 수락 대기 영상·그림은 대기 카드로, 나머지는 리스트로) */
  private onDonation(m: Record<string, unknown>, content: Record<string, unknown> | null) {
    const { ctx, to } = this;
    const d0 = socketToDonation(m);
    if (!d0) return;
    // 크루 후원: [멤버] 메시지, UP 유형은 리스트에 넣지 않는다. 점수는 웹소켓으로 오지 않아 방송 정보를 다시 받는다
    if (Number(m.code_ex) === 1600) {
      const crew = (content?.crew ?? {}) as Record<string, unknown>;
      // 크루 후원이 오면 점수가 바뀌었고, 다른 곳에서 시작한 방송일 수도 있다
      void to.crew.sync();
      if (crew.crew_donation_type === 'UP') return;
      if (crew.memberName) d0.text = `[${String(crew.memberName)}] ${d0.text ?? ''}`.trim();
    }
    // 수락 대기 영상: 리스트가 아니라 대기 중인 후원으로
    if (m.intercept === 1 && d0.kind === 'video') return to.pending.addVideo(d0, m);
    // 그림 자동 재생이 꺼져 있으면 그림 후원은 수락 대기
    if (d0.kind === 'drawing' && !ctx.d.drawingAutoplay) return to.pending.addDrawing(d0, m);
    const d: Donation = to.vote.fill(d0);
    this.received++;
    ctx.addToList([d]);
    // 재생 중인 후원 표시: 알림창이 열린 뒤 받은 후원을 받은 순서대로 줄 세운다
    to.playing.onLiveDonation(d.id);
    const live = ctx.d.live;
    if (live.state === 'connected') ctx.set({ live: { ...live, received: this.received } });
  }
}
