// 서버 모드: 후원 리스트 (알림 목록 받기 · 차단 목록 · 다시 재생 · 차단/해제).
//
// 리스트는 세 목록을 합친 것이다: 알림 목록(전체 탭) + 뽑기 기록(draw.ts) + 게임 후원(games.ts).
// 알림 목록의 뽑기·게임 행은 쓰지 않고 각 전용 목록을 쓴다.
// 실시간 후원(웹소켓)은 realtime.ts가 넣는다. 알림 목록을 요청하는 동안 웹소켓으로 받은 후원은 응답에 아직 없을 수 있어 남긴다.
// 쓰는 곳: serverBackend.ts (다시 받기, 후원 리스트 공개 메서드)
import { keepPerTab } from '../base';
import { alertListToDonations, type HttpResult } from '../toonaServer';
import { errText, type ServerContext } from './context';
import type { Draws } from './draw';
import type { Games } from './games';
import type { Votes } from './vote';

export class DonationList {
  constructor(
    private ctx: ServerContext,
    private other: { vote: Votes; draw: Draws; games: Games },
  ) {}

  /** 알림 목록 응답 → 리스트 (since = 요청 직전 순번) */
  applyList(list: PromiseSettledResult<HttpResult>, since: number) {
    const { ctx } = this;
    const { vote, draw, games } = this.other;
    if (list.status === 'fulfilled') {
      vote.rememberTable(list.value.body);
      const items = alertListToDonations(list.value.body)
        .filter((d) => d.kind !== 'draw' && d.kind !== 'game')
        .map((d) => vote.fill(d));
      // 요청하는 동안 웹소켓으로 받은 후원은 목록 응답에 아직 없을 수 있어 남긴다
      const ids = new Set(items.map((d) => d.id));
      const newer = ctx.d.donations.filter((d) => d.kind !== 'draw' && d.kind !== 'game' && !ids.has(d.id) && ctx.touches.touchedAfter(d.id, since));
      ctx.set({ donations: keepPerTab([...items, ...newer, ...draw.records, ...games.records]) });
      if (list.value.status !== 200 || (!items.length && !Array.isArray((list.value.body as { list?: unknown })?.list))) {
        ctx.toast(`알림 목록 응답을 읽지 못했습니다 (HTTP ${list.value.status}). 설정 > 투네이션 연동에서 연동 기록을 저장해 전달해 주세요.`, 'error', 5000);
      }
    } else ctx.toast(`알림 목록을 받지 못했습니다: ${errText(list.reason)}`, 'error', 5000);
  }

  /** 차단 목록 응답 → 차단한 후원자 (응답은 목록 또는 {list}, 항목은 계정 글자 또는 {acc}) */
  applyBlocks(blocks: PromiseSettledResult<HttpResult>) {
    if (blocks.status !== 'fulfilled') return;
    const raw = (blocks.value.body as { list?: unknown })?.list ?? blocks.value.body;
    if (!Array.isArray(raw)) return;
    const ids = raw.map((b) => (b && typeof b === 'object' ? (b as { acc?: unknown }).acc : b)).filter((x): x is string => typeof x === 'string' && !!x);
    this.ctx.set({ blockedDonors: ids.map((a) => `acc:${a}`) });
  }

  replay(id: string) {
    const { ctx } = this;
    // 게임 후원: replay/{idx_game}/3
    if (id.startsWith('g:')) {
      void ctx.call({ method: 'POST', path: '/streamer/submit/alert/replay/{game}/3', vars: { game: id.slice(2) }, form: {} }).catch((e) => ctx.fail('다시 재생하지 못했습니다', e));
      return ctx.toast('게임 후원 다시 재생을 요청했습니다.');
    }
    if (id.startsWith('rv2:')) {
      void ctx.call({ method: 'POST', path: '/dapi/streamer/submit/roulette_v2/replay/{hash}', form: { idx_log: id.slice(4) } }).catch((e) => ctx.fail('다시 재생하지 못했습니다', e));
      return ctx.toast('뽑기 다시 재생을 요청했습니다.');
    }
    const d = ctx.d.donations.find((x) => x.id === id);
    if (!d?.server) return ctx.toast('다시 재생할 수 없는 후원입니다.', 'error');
    if (!d.server.replay) return ctx.toast('이 알림은 다시 재생할 수 없습니다.', 'error');
    void ctx.send({ name: 'replay', time: d.server.time, replayType: d.server.replay });
    ctx.toast(`다시 재생을 요청했습니다: ${d.nickname}`);
  }

  block(donorId: string) {
    const { ctx } = this;
    const acc = accOf(donorId);
    if (!acc) return ctx.toast('계정 정보가 없어 차단할 수 없습니다.', 'error');
    ctx.set((s) => ({ blockedDonors: s.blockedDonors.includes(donorId) ? s.blockedDonors : [...s.blockedDonors, donorId] }));
    void ctx.send({ name: 'block', acc, on: true }, () => ctx.set((s) => ({ blockedDonors: s.blockedDonors.filter((x) => x !== donorId) })));
  }

  unblock(donorId: string) {
    const { ctx } = this;
    const acc = accOf(donorId);
    ctx.set((s) => ({ blockedDonors: s.blockedDonors.filter((x) => x !== donorId) }));
    if (acc) void ctx.send({ name: 'block', acc, on: false });
  }
}

/** 후원자 id(acc:계정) → 서버 계정. 계정이 없는 후원자(nick:)는 '' */
const accOf = (donorId: string) => (donorId.startsWith('acc:') ? donorId.slice(4) : '');
