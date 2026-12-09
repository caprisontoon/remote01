// 서버 모드: 재생 중인 후원 표시 (통합 알림창 싱크, p46).
//
// 설치형 메인 프로세스가 '보이지 않는 통합 알림창'을 열어 두고, 그 알림창이 지금 무엇을 재생하는지 알려 준다(alertboxPlaying).
// 여기서는 그 알림을 후원 리스트의 어느 후원인지 찾아 강조(playingIds)한다. 목업처럼 타이머로 재생을 흉내 내지 않는다.
// 찾는 방법(toonaServer.ts의 순수 함수):
//   1) 패킷에 시각이 있으면 시각으로 (playingDonationId)
//   2) 알림창이 받은 시각과 리모컨이 받은 시각이 가장 가까운 같은 알림 (matchByArrival, liveArrivals)
//   3) 받은 순서대로 줄 세운 후원 중 앞에서부터 같은 알림 (matchFromQueue, liveQueue)
// 쓰는 곳: serverBackend.ts (로그인 후 알림창 열기), realtime.ts (재생 알림·실시간 후원)
import { readSettings } from '../localStore';
import { matchByArrival, matchFromQueue, playingDonationId, type AlertboxPlayingInfo } from '../toonaServer';
import type { ServerContext, ServerFeature } from './context';

export class AlertboxSync implements ServerFeature {
  /** 알림창이 지금 재생 중인 알림 (없으면 null) */
  private playing: AlertboxPlayingInfo | null = null;
  /** 알림창을 연 뒤 실시간으로 받은 후원 (받은 순서, 알림창이 아직 재생하지 않은 것) */
  private liveQueue: string[] = [];
  /** 같은 후원들을 받은 시각 (알림창이 받은 시각과 맞춘다) */
  private liveArrivals: { id: string; at: number }[] = [];

  constructor(private ctx: ServerContext) {}

  onLeave() {
    void this.ctx.srv.alertboxStop?.();
    this.playing = null;
    this.liveQueue = [];
    this.liveArrivals = [];
  }

  /** 저장된 통합 알림창 주소로 보이지 않는 알림창을 연다 (설정 > 투네이션 연동) */
  start() {
    const url = String(readSettings().serverAlertbox ?? '');
    if (url) void this.ctx.srv.alertboxStart?.(url);
    else this.ctx.set({ alertbox: { state: 'off' } });
  }

  /** 알림창이 재생을 시작(또는 끝)했다 */
  onPlaying(p: AlertboxPlayingInfo | null) {
    const { ctx } = this;
    this.playing = p;
    ctx.set({ playingIds: [] });
    this.sync();
    // 진단: 알림창이 무엇을 재생하는지와 리스트에서 찾은 후원 (재생 중인 후원 강조가 안 될 때 원인 확인)
    if (p) {
      const id = ctx.d.playingIds[0];
      void ctx.srv.note?.(`알림창 재생: ${p.codeName || '-'} code_ex=${p.codeEx} time=${p.time || '-'} 받은 시각=${p.arrivedAt ? new Date(p.arrivedAt).toISOString().slice(11, 23) : '-'} ${p.name} ${p.amount} → 리스트 ${id ? `일치(${id})` : '일치하는 후원 없음'} [패킷 항목: ${p.keys ?? '-'}]`);
    } else void ctx.srv.note?.('알림창 재생 끝');
  }

  /** 실시간으로 리스트에 넣은 후원: 알림창이 열려 있으면 받은 순서대로 줄 세운다 (알림창도 이 순서로 재생) */
  onLiveDonation(id: string) {
    if (this.ctx.d.alertbox.state === 'off') return;
    this.liveQueue = [...this.liveQueue, id].slice(-3000);
    this.liveArrivals = [...this.liveArrivals, { id, at: Date.now() }].slice(-3000);
    // 알림창이 이 후원을 리모컨보다 먼저 재생하기 시작했을 수 있다
    if (this.playing && !this.ctx.d.playingIds.length) this.sync();
  }

  /** 알림창이 지금 재생 중인 알림 → 후원 리스트 강조 */
  private sync() {
    const { ctx } = this;
    const p = this.playing;
    let id: string | null = null;
    if (p) {
      // 패킷에 시각이 있으면 시각으로, 없으면(실제 알림창) 받은 시각·받은 순서로 맞춘다
      id = playingDonationId(p, ctx.d.donations) ?? matchByArrival(this.liveArrivals, ctx.d.donations, p);
      if (id) {
        // 받은 순서 줄도 맞춰 둔다 (받은 시각이 없는 알림이 올 때 쓰는 예비 방법)
        const i = this.liveQueue.indexOf(id);
        if (i >= 0) this.liveQueue = this.liveQueue.slice(i + 1);
      } else {
        const r = matchFromQueue(this.liveQueue, ctx.d.donations, p);
        id = r.id;
        this.liveQueue = r.queue;
      }
    }
    // 알림창이 끝났다고 알려 줄 때(onPlaying(null))까지 강조를 유지한다
    const next = id ? [id] : [];
    if (next.join() !== ctx.d.playingIds.join()) ctx.set({ playingIds: next });
  }
}
