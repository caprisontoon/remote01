// 서버 모드: 방송 채팅 (채팅 위젯).
// 로그인한 계정에 연결된 트위치·치지직 채널의 채팅을 설치형 메인 프로세스가 받아 이벤트(chat, chatStatus)로 보내 준다.
// 유튜브 채팅은 아직 연결하지 않는다.
// 쓰는 곳: serverBackend.ts (로그인 후 시작), realtime.ts (채팅·연결 상태 이벤트)
import type { ServerEvent } from '../toonaServer';
import type { ServerContext, ServerFeature } from './context';

type ChatStatus = Extract<ServerEvent, { type: 'chatStatus' }>['status'];
type ChatMessage = Extract<ServerEvent, { type: 'chat' }>['msg'];

export class LiveChat implements ServerFeature {
  /** 연결 안내를 이미 띄운 플랫폼 (다시 연결될 때마다 알리지 않게) */
  private open = new Set<string>();
  /** 오류 안내를 이미 띄운 플랫폼 */
  private errorShown = new Set<string>();

  constructor(private ctx: ServerContext) {}

  onLeave() {
    void this.ctx.srv.chatStop();
  }

  /** 연결 계정의 트위치·치지직 채널 채팅을 받는다 (유튜브는 아직 지원하지 않는다) */
  start() {
    const { ctx } = this;
    const ch = ctx.info?.channels ?? {};
    this.open.clear();
    this.errorShown.clear();
    if (!ch.twitch && !ch.chzzk) {
      if (ch.youtube) ctx.toast('유튜브 채팅은 아직 연결하지 않습니다. 트위치·치지직 채널이 연결되어 있으면 채팅이 보입니다.', 'info', 5000);
      return;
    }
    void ctx.srv.chatStart({ twitch: ch.twitch, chzzk: ch.chzzk });
  }

  /** 채팅 한 줄 (최근 300개만 둔다) */
  onMessage(msg: ChatMessage) {
    this.ctx.set((s) => ({ chat: [...s.chat.slice(-299), msg] }));
  }

  onStatus(st: ChatStatus) {
    const name = st.platform === 'twitch' ? '트위치' : '치지직';
    if (st.state === 'open' && !this.open.has(st.platform)) this.ctx.toast(`${name} 채팅에 연결되었습니다.`);
    if (st.state === 'open') this.open.add(st.platform);
    if (st.state === 'error' && st.message && !this.errorShown.has(st.platform)) {
      this.errorShown.add(st.platform);
      this.ctx.toast(st.message, 'error', 5000);
    }
  }
}
