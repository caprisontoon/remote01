// 서버 모드: 게임 후원 (후원 리스트의 게임 탭).
// 게임 탭은 게임 후원 전용 목록(records)을 쓴다. HTTP 목록 + 웹소켓으로 온 게임 후원을 합친다.
// 쓰는 곳: serverBackend.ts (알림 목록과 합치기), realtime.ts (content.game 패킷)
import type { Donation } from '../../types';
import { LIST_LIMIT } from '../../lib/donation';
import { keepPerTab } from '../base';
import { gameFromSocket, gamesFrom } from '../serverWidgets';
import type { ServerContext, ServerFeature } from './context';

export class Games implements ServerFeature {
  /** 게임 후원 (게임 탭) */
  records: Donation[] = [];

  constructor(private ctx: ServerContext) {}

  onEnter() {
    this.records = [];
  }

  onReload() {
    return this.load();
  }

  /** 웹소켓 content.game: 게임 탭 맨 앞에 넣는다 */
  onSocket(content: Record<string, unknown>) {
    const g = gameFromSocket(content);
    if (!g) return;
    this.records = [g, ...this.records.filter((x) => x.id !== g.id)].slice(0, LIST_LIMIT);
    this.ctx.addToList([g]);
  }

  private async load() {
    const { ctx } = this;
    const session = ctx.session;
    const since = ctx.touches.now;
    try {
      const snap = gamesFrom(await ctx.call({ method: 'POST', path: '/service/fetch/gamedonation/{hash}', form: {} }));
      if (session !== ctx.session) return;
      // 요청하는 동안 웹소켓으로 받은 게임 후원은 남긴다. 탭 최대 개수까지만
      const ids = new Set(snap.map((g) => g.id));
      const newer = this.records.filter((g) => !ids.has(g.id) && ctx.touches.touchedAfter(g.id, since));
      this.records = keepPerTab([...newer, ...snap]);
      ctx.set((s) => ({ donations: keepPerTab([...s.donations.filter((d) => d.kind !== 'game'), ...this.records]) }));
    } catch (e) {
      if (session === ctx.session) ctx.fail('게임 후원 목록을 받지 못했습니다', e);
    }
  }
}
