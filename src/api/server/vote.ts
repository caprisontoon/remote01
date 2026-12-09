// 서버 모드: 투표 위젯과 투표 후원 표시.
//  - 진행 중인 투표·프리셋을 받고, 시작·정지·재개·종료·시간 수정을 보낸 뒤 서버의 현재 투표로 다시 맞춘다.
//  - 투표 후원 행에는 투표 제목과 고른 항목을 채운다 (fill). 모르는 투표면 받아 와서 다시 채운다.
//  - 예약 시작·마감 표시는 공통 1초 타이머(base.ts tickVote)가 한다.
// 쓰는 곳: serverBackend.ts (투표 공개 메서드·알림 목록), realtime.ts (voting 패킷·실시간 투표 후원)
import type { Donation, VoteForm } from '../../types';
import { voteCreateBody, voteFromStatus, votePresetsFrom, voteTableFrom, withVoteChoice, type VoteTable } from '../serverWidgets';
import type { ServerContext, ServerFeature } from './context';

export class Votes implements ServerFeature {
  /** 투표 해시 → 제목·항목 (알림 목록의 voting과 따로 받은 투표 정보) */
  private table: VoteTable = {};
  /** 받아 오는 중인 투표 해시 (같은 투표를 겹쳐 요청하지 않게) */
  private fetching = new Set<string>();
  private syncTimer?: ReturnType<typeof setTimeout>;

  constructor(private ctx: ServerContext) {}

  onReload() {
    return this.load();
  }

  onLeave() {
    clearTimeout(this.syncTimer);
  }

  /** 웹소켓 voting 패킷: 실시간 패킷을 먼저 보여 주고, 패킷에 빠진 값이 있을 수 있어 잠시 뒤 서버의 현재 투표로 맞춘다 */
  onPacket(data: unknown) {
    this.apply(data);
    clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => void this.load(), 800);
  }

  /** 알림 목록 응답의 voting(투표 해시 → 제목·항목)을 기억한다 */
  rememberTable(listBody: unknown) {
    this.table = { ...this.table, ...voteTableFrom(listBody) };
  }

  /** 투표 후원에 투표 제목·고른 항목을 채운다. 모르는 투표면 받아 와서 다시 채운다 */
  fill(d: Donation): Donation {
    const v = d.server?.vote;
    if (d.kind !== 'vote' || !v) return d;
    if (!this.table[v.hash]) void this.fetchInfo(v.hash);
    return withVoteChoice(d, v, this.table);
  }

  start(form: VoteForm) {
    const { ctx } = this;
    void (async () => {
      try {
        const r = (await ctx.call({ method: 'POST', path: '/streamer/submit/voting/create/{hash}', form: voteCreateBody(form) })) as { code?: unknown; message?: unknown } | null;
        if (r && typeof r === 'object' && 'code' in r) {
          return ctx.toast(`투표를 시작하지 못했습니다. 크리에이터 페이지 > 위젯 > 투표 > 투표위젯 설정에서 '투표 사용하기'가 켜져 있는지 확인해 주세요.${r.message ? ` (${String(r.message)})` : ''}`, 'error', 6000);
        }
        await this.load();
      } catch (e) {
        ctx.fail('투표를 시작하지 못했습니다', e);
      }
    })();
  }

  pause() {
    this.action('/streamer/submit/voting/pause/{hash}', '투표를 정지');
  }
  resume() {
    this.action('/streamer/submit/voting/resume/{hash}', '투표를 재개');
  }
  end() {
    this.action('/streamer/submit/voting/abort/{hash}', '투표를 종료');
  }
  /** 시간 수정: 새 총 시간(초)을 보낸다 (기존 앱 VotingModify) */
  setTime(totalSeconds: number) {
    this.action('/streamer/submit/voting/changetime/{hash}?duration={dur}', '투표 시간을 수정', { dur: Math.max(1, Math.round(totalSeconds)) }, '투표 시간을 수정했습니다.');
  }

  /** 진행 중인 투표·프리셋을 받는다 */
  private async load() {
    const { ctx } = this;
    const session = ctx.session;
    try {
      const [presets, cur] = await Promise.all([
        ctx.call({ method: 'GET', path: '/service/voting/preset/{hash}' }),
        ctx.call({ method: 'GET', path: '/service/voting/current/{hash}' }),
      ]);
      if (session !== ctx.session) return;
      ctx.set({ votePresets: votePresetsFrom(presets) });
      this.apply(cur);
    } catch (e) {
      if (session === ctx.session) ctx.fail('투표 정보를 받지 못했습니다', e);
    }
  }

  private apply(cur: unknown) {
    this.ctx.set({ vote: voteFromStatus(cur) });
  }

  /** 투표 조작 요청 → 서버의 현재 투표로 다시 맞춘다 */
  private action(path: string, label: string, vars?: Record<string, string | number>, done?: string) {
    const { ctx } = this;
    void (async () => {
      try {
        await ctx.call({ method: 'GET', path, vars });
        await this.load();
        if (done) ctx.toast(done);
      } catch (e) {
        ctx.fail(`${label}하지 못했습니다`, e);
      }
    })();
  }

  private async fetchInfo(hash: string) {
    const { ctx } = this;
    if (this.fetching.has(hash)) return;
    this.fetching.add(hash);
    try {
      const r = (await ctx.call({ method: 'GET', path: '/streamer/fetch/voting/hash/{vote}', vars: { vote: hash } })) as { title_text?: string; items?: unknown[] } | null;
      if (!r?.title_text) return;
      this.table[hash] = { title: r.title_text, items: Array.isArray(r.items) ? r.items.map(String) : [] };
      ctx.set((s) => ({ donations: s.donations.map((d) => (d.server?.vote?.hash === hash ? withVoteChoice(d, d.server.vote, this.table) : d)) }));
    } catch {
      /* 제목 없이 둔다 */
    } finally {
      this.fetching.delete(hash);
    }
  }
}
