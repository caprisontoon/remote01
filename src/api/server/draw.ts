// 서버 모드: 뽑기 (룰렛 v2) — 당첨 기록(뽑기 탭), 뽑기판 잔여, 완료 처리, 기록 검색.
// 뽑기 탭은 알림 목록의 뽑기 행 대신 뽑기 전용 목록(records)을 쓴다. 새 뽑기는 웹소켓 403·701이 오면 목록을 다시 받아 찾는다.
// 쓰는 곳: serverBackend.ts (뽑기 공개 메서드, 알림 목록과 합치기), realtime.ts (403·701 패킷)
import type { Donation } from '../../types';
import type { DrawSearchQuery, DrawSearchResult } from '../backend';
import { keepPerTab } from '../base';
import { DRAW_CATEGORY, drawFromList } from '../serverWidgets';
import type { ServerContext, ServerFeature } from './context';

export class Draws implements ServerFeature {
  /** 뽑기 당첨 기록 (뽑기 탭) */
  records: Donation[] = [];
  /** 로그인 뒤 뽑기 기록을 한 번 받았는지 (처음 받은 기록은 새 뽑기로 세지 않는다) */
  private loaded = false;

  constructor(private ctx: ServerContext) {}

  onEnter() {
    this.records = [];
    this.loaded = false;
  }

  onReload() {
    return this.load();
  }

  onLeave() {
    this.loaded = false;
  }

  async load() {
    const { ctx } = this;
    const session = ctx.session;
    try {
      const r = drawFromList(await ctx.call({ method: 'GET', path: '/streamer/fetch/roulette_v2/list/{hash}' }));
      if (session !== ctx.session) return;
      // 뽑기 탭 배지: 전에 받은 기록에 없던 뽑기 수만큼 올린다 (로그인 뒤 처음 받은 기록은 세지 않는다)
      const before = new Set(this.records.map((d) => d.id));
      const added = this.loaded ? r.records.filter((d) => d.id.startsWith('rv2:') && !before.has(d.id)).length : 0;
      this.loaded = true;
      this.records = r.records;
      ctx.set((s) => ({
        drawBoards: r.boards,
        donations: keepPerTab([...s.donations.filter((d) => d.kind !== 'draw'), ...r.records]),
        ...(added ? { unseen: { ...s.unseen, draw: s.unseen.draw + added } } : {}),
      }));
    } catch (e) {
      if (session === ctx.session) ctx.fail('뽑기 기록을 받지 못했습니다', e);
    }
  }

  /** 완료 처리 (뽑기 탭에서 고른 당첨 기록) */
  complete(ids: string[]) {
    const { ctx } = this;
    const idx = ids.filter((i) => i.startsWith('rv2:')).map((i) => i.slice(4));
    if (!idx.length) return;
    ctx.set((s) => ({ donations: s.donations.map((d) => (ids.includes(d.id) ? { ...d, completed: true } : d)) }));
    void (async () => {
      try {
        await ctx.call({ method: 'POST', path: '/dapi/streamer/submit/roulette_v2/reward_check/{hash}', form: { target: idx.join(',') } });
      } catch (e) {
        ctx.fail('완료 처리하지 못했습니다', e);
      }
      await this.load();
    })();
  }

  async search(q: DrawSearchQuery): Promise<DrawSearchResult> {
    try {
      const body = await this.ctx.call({
        method: 'POST',
        path: '/dapi/streamer/submit/roulette_v2/search/{hash}',
        form: { hash: q.boardId === 'all' ? '' : q.boardId, category: DRAW_CATEGORY[q.field], from: q.from, to: q.to, keyword: q.keyword.trim() },
      });
      const r = drawFromList(body);
      return { items: r.records.sort((a, b) => b.createdAt - a.createdAt), overLimit: r.overLimit };
    } catch (e) {
      this.ctx.fail('뽑기 검색에 실패했습니다', e);
      return { items: [], overLimit: false };
    }
  }
}
