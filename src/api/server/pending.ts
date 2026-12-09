// 서버 모드: 대기 중인 후원 (퀘스트 · 럭키박스 · 플레이 · 수락 대기 영상 · 수락 대기 그림).
//
// 카드가 생기고 바뀌고 끝나는 길은 셋이다:
//   1) HTTP 목록 (퀘스트·럭키박스·플레이만. 로그인·다시 받기 때)
//   2) 웹소켓 (새 카드, 진행 상태, 결과 → 결과는 후원 리스트 행으로)
//   3) 이 기기 조작 (수락·거절·성공/실패·상자 열기·도전·정답·포기)
// 늦게 온 HTTP 목록이 그 사이 웹소켓·조작으로 바뀐 카드를 덮어쓰지 않도록 바뀐 순번(ctx.touches)을 남긴다.
// 마감(시간 초과)은 서버가 처리하고 결과를 웹소켓으로 보내 준다. 이 기기에서 지우거나 가짜 실패 행을 만들지 않는다.
//
// 영상·그림은 목록 API가 없어 웹소켓으로 받은 값(videoRefs·drawingRefs)으로만 수락·거절할 수 있다.
// 그래서 요청이 실패하면 카드를 되살리고, 다른 기기가 먼저 처리했으면(remote_sync) 끝난 후원으로 리스트에 넣는다.
// 쓰는 곳: serverBackend.ts (대기 후원 공개 메서드), realtime.ts (퀘스트·럭키박스·플레이·영상·그림·remote_sync 패킷)
import { decompressFromBase64 } from 'lz-string';
import type { Donation, DrawingPoint, PendingItem } from '../../types';
import { luckyResult, luckyToPending, playAnswer, playResultOf, playToPending, questResult, questToPending } from '../serverWidgets';
import { decodeReplayData, type ServerCall } from '../toonaServer';
import type { ServerContext, ServerFeature } from './context';

type VideoRef = { forward: string; time: string; donation: Donation };
type DrawingRef = { replayRaw: string; time: string; info: string; donation: Donation };

export class Pending implements ServerFeature {
  /** 수락 대기 영상: 대기 카드 id → 수락·거절에 필요한 값 */
  private videoRefs = new Map<string, VideoRef>();
  /** 수락 대기 그림: 대기 카드 id → 수락·거절에 필요한 값 (p = replay_data 원본, 획 데이터 주소) */
  private drawingRefs = new Map<string, DrawingRef>();
  /** 수락·거절 요청 중인 영상·그림 카드 id → 그 사이 다른 기기(또는 서버 메아리)에서 처리됐는지 */
  private deciding = new Map<string, boolean>();
  /**
   * 기한이 지난 카드 확인: 서버 카드는 이 PC 시계로 지우지 않고 서버 결과를 기다린다.
   * 결과 패킷을 놓쳐 카드가 계속 남지 않도록, 기한이 지나고 10초가 넘은 카드가 있으면 목록을 다시 받아 서버 상태를 따른다 (카드마다 한 번).
   */
  private expiryTimer?: ReturnType<typeof setInterval>;
  private rechecked = new Set<string>();

  constructor(private ctx: ServerContext) {}

  onEnter() {
    this.videoRefs.clear();
    this.drawingRefs.clear();
    this.deciding.clear();
    this.rechecked.clear();
    clearInterval(this.expiryTimer);
    this.expiryTimer = setInterval(() => this.recheckExpired(), 5_000);
  }

  private recheckExpired() {
    const now = Date.now();
    const overdue = this.ctx.d.pending.filter((p) => Number.isFinite(p.deadline) && p.deadline + 10_000 < now && !this.rechecked.has(p.id));
    if (!overdue.length) return;
    for (const p of overdue) this.rechecked.add(p.id);
    void this.load();
  }

  onReload() {
    return this.load();
  }

  onLeave() {
    this.deciding.clear();
    this.rechecked.clear();
    clearInterval(this.expiryTimer);
    this.expiryTimer = undefined;
  }

  // ------------------------------------------------------------------ 목록 (HTTP)

  private async load() {
    const { ctx } = this;
    const session = ctx.session;
    const since = ctx.touches.now;
    const [q, l, p] = await Promise.allSettled([
      ctx.call({ method: 'GET', path: '/streamer/fetch/quest/list/{hash}' }),
      ctx.call({ method: 'GET', path: '/streamer/fetch/luckybox/list/{hash}' }),
      ctx.call({ method: 'GET', path: '/streamer/fetch/playbox/list/{hash}' }),
    ]);
    if (session !== ctx.session) return;
    const arr = (r: PromiseSettledResult<unknown>, key: string) =>
      r.status === 'fulfilled' && Array.isArray((r.value as Record<string, unknown> | null)?.[key]) ? ((r.value as Record<string, unknown>)[key] as Record<string, unknown>[]) : [];
    const items: PendingItem[] = [
      ...arr(q, 'quest_active').map(questToPending),
      ...arr(l, 'luckybox_pending').map(luckyToPending),
      ...arr(p, 'playbox_pending').map((x) => playToPending(x)),
    ].filter((x): x is PendingItem => !!x);
    // 수락 대기 영상·그림은 목록 API가 없어 웹소켓으로 받은 것을 유지한다.
    // 요청하는 동안 웹소켓·이 기기에서 생기거나 바뀌거나 끝난 카드는 지금 상태를 따른다 (늦게 온 목록이 되살리거나 지우지 않게)
    // 목록 요청이 실패한 종류는 지금 있는 카드를 그대로 둔다 (실패했다고 카드가 사라지지 않게)
    const keep = new Set<string>(['video', 'drawing']);
    if (q.status === 'rejected') keep.add('quest');
    if (l.status === 'rejected') keep.add('luckybox');
    if (p.status === 'rejected') keep.add('play');
    ctx.set((s) => ({
      pending: [
        ...items.filter((x) => !ctx.touches.touchedAfter(x.id, since)),
        ...s.pending.filter((x) => keep.has(x.kind) || ctx.touches.touchedAfter(x.id, since)),
      ],
    }));
    const failed = [q, l, p].filter((r) => r.status === 'rejected').length;
    if (failed) ctx.toast(`대기 중인 후원 일부를 받지 못했습니다 (${failed}건).`, 'error', 4000);
  }

  private upsert(item: PendingItem) {
    this.ctx.touches.touch(item.id);
    this.ctx.set((s) => ({ pending: s.pending.some((x) => x.id === item.id) ? s.pending.map((x) => (x.id === item.id ? item : x)) : [...s.pending, item] }));
  }
  private drop(id: string) {
    this.ctx.touches.touch(id);
    this.ctx.set((s) => ({ pending: s.pending.filter((x) => x.id !== id) }));
  }

  // ------------------------------------------------------------------ 웹소켓

  /** 퀘스트 info 패킷: 대기·수락이면 카드, 결과면 카드를 지우고 리스트 행 */
  onQuest(info: Record<string, unknown>) {
    const id = `q:${String(info.quest_id ?? '')}`;
    const p = questToPending(info);
    if (p) return this.upsert(p);
    this.drop(id);
    const r = questResult(info);
    if (r) this.ctx.addToList([r]);
  }

  onLucky(lb: Record<string, unknown>) {
    const p = luckyToPending(lb);
    if (p) return this.upsert(p);
    this.drop(`lb:${String(lb.luckybox_id ?? '')}`);
    const r = luckyResult(lb);
    if (r) this.ctx.addToList([r]);
  }

  /** 플레이 패킷: 251 새 도전 · 252 도전 시작 · 254~258 끝 (결과 코드는 playResultOf) */
  onPlay(code: number, msg: Record<string, unknown>) {
    const pb = (msg.content as { playbox: Record<string, unknown> }).playbox;
    const id = `pb:${String(pb.playbox_id ?? '')}`;
    if (code === 251 || code === 252) {
      const p = playToPending(code === 252 ? { ...msg, content: { ...(msg.content as object), playbox: { ...pb, state: 2 } } } : msg);
      if (p) this.upsert(p);
      return;
    }
    const old = this.ctx.d.pending.find((x) => x.id === id);
    if (code === 256 || code === 254 || code === 255 || code === 257 || code === 258) this.drop(id);
    const result = playResultOf(code);
    if (result) {
      const base = old ?? playToPending(msg);
      if (base) this.ctx.addToList([{ id: `pr:${pb.playbox_id}`, kind: 'play', donorId: base.donorId, nickname: base.nickname, account: base.account, cash: base.cash, createdAt: Date.now(), title: base.kind === 'play' ? { choice: '객관식', initial: '초성', drawing: '그림' }[base.mode] : '', result }]);
    }
  }

  /** 수락 대기 영상 (intercept 1): 리스트가 아니라 대기 카드로 */
  addVideo(d: Donation, msg: Record<string, unknown>) {
    const time = d.server?.time ?? '';
    const id = `v:${time}`;
    this.videoRefs.set(id, { forward: String(msg.forward_data ?? ''), time, donation: d });
    this.upsert({ id, kind: 'video', donorId: d.donorId, nickname: d.nickname, account: d.account, cash: d.cash, createdAt: d.createdAt, title: d.title ?? '', platform: d.platform ?? 'Youtube', thumbnail: d.thumbnail ?? '', url: d.url ?? '', start: d.start, end: d.end, deadline: Infinity });
  }

  /** 그림 자동 재생이 꺼져 있을 때의 그림 후원: 대기 카드로 */
  addDrawing(d: Donation, msg: Record<string, unknown>) {
    const time = d.server?.time ?? '';
    const id = `d:${time}`;
    const painting = (decodeReplayData(msg.replay_data)?.painting ?? {}) as { painting_title?: unknown; painting_info?: unknown };
    this.drawingRefs.set(id, { replayRaw: String(msg.replay_data ?? ''), time, info: String(painting.painting_info ?? ''), donation: d });
    this.upsert({ id, kind: 'drawing', donorId: d.donorId, nickname: d.nickname, account: d.account, cash: d.cash, createdAt: d.createdAt, title: String(painting.painting_title ?? d.title ?? ''), deadline: Infinity });
  }

  /** remote_sync: 다른 기기에서 영상·그림을 처리했으면 이 기기의 대기 항목도 끝낸다 (time = 그 후원의 시각) */
  onRemoteDecision(time: string) {
    for (const [id, refs] of [[`v:${time}`, this.videoRefs], [`d:${time}`, this.drawingRefs]] as const) {
      // 이 기기가 요청 중이면 그쪽이 행을 넣는다 (여기서도 넣으면 두 줄이 된다)
      if (this.deciding.has(id)) {
        this.deciding.set(id, true);
        continue;
      }
      const ref = refs.get(id);
      if (!ref) continue;
      refs.delete(id);
      this.drop(id);
      this.ctx.addToList([ref.donation]);
    }
  }

  // ------------------------------------------------------------------ 이 기기 조작

  accept(id: string) {
    const p = this.ctx.d.pending.find((x) => x.id === id);
    if (!p) return;
    if (p.kind === 'quest') {
      void this.request('퀘스트를 수락', { method: 'POST', path: '/streamer/submit/quest/accept/{quest}', vars: { quest: id.slice(2) }, form: { hash: '{hash}' } });
      return;
    }
    if (p.kind === 'video') void this.decideVideo(id, true);
    if (p.kind === 'drawing') void this.decideDrawing(id, true);
  }

  reject(id: string) {
    const p = this.ctx.d.pending.find((x) => x.id === id);
    if (!p) return;
    if (p.kind === 'quest') {
      this.drop(id);
      void this.request('퀘스트를 거절', { method: 'POST', path: '/streamer/submit/quest/reject/{quest}', vars: { quest: id.slice(2) }, form: { hash: '{hash}' } });
      return;
    }
    if (p.kind === 'video') void this.decideVideo(id, false);
    if (p.kind === 'drawing') void this.decideDrawing(id, false);
  }

  resolveQuest(id: string, success: boolean) {
    void this.request(success ? '퀘스트를 성공 처리' : '퀘스트를 실패 처리', {
      method: 'POST',
      path: '/streamer/submit/quest/finalize/{quest}',
      vars: { quest: id.slice(2) },
      form: { hash: '{hash}', quest_result: success ? 1 : 0 },
    });
  }

  /** 상자 번호는 1부터 */
  pickLuckyBox(id: string, box: number) {
    void this.request('럭키박스를 열', { method: 'POST', path: '/streamer/submit/luckybox/finalize/{box}', vars: { box: id.slice(3) }, form: { hash: '{hash}', box_num: box } });
  }

  startPlay(id: string) {
    void this.request(
      '플레이 도전을 시작',
      { method: 'POST', path: '/streamer/submit/playbox/accept/{play}?hash={hash}', vars: { play: id.slice(3) } },
      (b) => {
        const r = b as { code?: unknown; limit_time?: unknown } | null;
        if (Number(r?.code) === 406) return '이미 도전 중인 플레이입니다.';
        if (r && 'code' in r && Number(r.code) !== 200) return `응답 코드 ${String(r.code)}`;
        return null;
      },
    );
  }

  submitPlay(id: string, answer: string) {
    const p = this.ctx.d.pending.find((x) => x.id === id);
    if (!p || p.kind !== 'play') return;
    void this.request(
      '정답을 제출',
      { method: 'POST', path: '/streamer/submit/playbox/solve/{play}?hash={hash}&answer={answer}', vars: { play: id.slice(3), answer: playAnswer(p, answer) } },
      (b) => {
        const r = b as { code?: unknown } | null;
        if (Number(r?.code) === 404) return '이미 끝난 플레이입니다.';
        if (r && 'code' in r && Number(r.code) !== 200) return `응답 코드 ${String(r.code)}`;
        return null;
      },
    );
  }

  giveUpPlay(id: string) {
    void this.request('플레이를 포기', { method: 'POST', path: '/streamer/submit/playbox/giveup/{play}?hash={hash}', vars: { play: id.slice(3) } });
  }

  /** 그림 후원 미리보기 획: 웹소켓으로 받은 획 데이터 주소에서 받아 푼다 */
  async drawingStrokes(id: string): Promise<DrawingPoint[] | null> {
    const ref = this.drawingRefs.get(id);
    if (!ref?.info) return null;
    const text = await this.ctx.srv.fetchText(ref.info);
    if (!text) return null;
    try {
      const pts = JSON.parse(decompressFromBase64(text.trim()) || '[]');
      return Array.isArray(pts) ? pts : null;
    } catch {
      return null;
    }
  }

  // ------------------------------------------------------------------ 요청

  /** 대기 카드 요청: 실패하면 알리고 목록을 다시 받는다 */
  private async request(label: string, c: ServerCall, check?: (body: unknown) => string | null) {
    try {
      const body = await this.ctx.call(c);
      const err = check?.(body);
      if (err) throw new Error(err);
      return true;
    } catch (e) {
      this.ctx.fail(`${label}하지 못했습니다`, e);
      void this.load();
      return false;
    }
  }

  /** 영상 수락: forward(p=forward_data) / 거절: deny/{time}. 그다음 broadcast(p=time, s=1|2) */
  private async decideVideo(id: string, allow: boolean) {
    const ref = this.videoRefs.get(id);
    if (!ref) return this.drop(id);
    const first: ServerCall = allow
      ? { method: 'POST', path: '/streamer/submit/alert/forward/{hash}', form: { p: ref.forward } }
      : { method: 'POST', path: '/streamer/submit/alert/deny/{time}', vars: { time: ref.time }, form: {} };
    await this.decide(id, ref, this.videoRefs, allow ? '영상을 수락' : '영상을 거절', first, allow);
  }

  /** 그림 수락: painting/accept, 거절: painting/reject (p = replay_data 원본). 그다음 broadcast(p=time, s=1|2) */
  private async decideDrawing(id: string, allow: boolean) {
    const ref = this.drawingRefs.get(id);
    if (!ref) return this.drop(id);
    const label = allow ? '그림을 수락' : '그림을 거절';
    await this.decide(id, ref, this.drawingRefs, label, { method: 'POST', path: allow ? '/streamer/submit/painting/accept/{hash}' : '/streamer/submit/painting/reject/{hash}', form: { p: ref.replayRaw } }, allow);
  }

  /**
   * 영상·그림 수락/거절 공통. 요청 전에 참조를 꺼내 두어, 응답보다 먼저 온 remote_sync(서버 메아리)가 같은 행을 또 넣지 않게 한다.
   * 첫 요청이 실패하면 카드를 되살린다 (영상·그림은 목록 API가 없어 지우면 다시 받을 수 없다)
   */
  private async decide<R extends { time: string; donation: Donation }>(id: string, ref: R, refs: Map<string, R>, label: string, first: ServerCall, allow: boolean) {
    const { ctx } = this;
    const card = ctx.d.pending.find((x) => x.id === id);
    const session = ctx.session;
    refs.delete(id);
    this.deciding.set(id, false);
    this.drop(id);
    const ok = await this.request(label, first);
    const elsewhere = this.deciding.get(id) === true;
    this.deciding.delete(id);
    if (session !== ctx.session) return;
    if (!ok) {
      // 그 사이 다른 기기에서 처리됐으면 끝난 후원으로 둔다
      if (elsewhere) return ctx.addToList([ref.donation]);
      refs.set(id, ref);
      if (card) this.upsert(card);
      return;
    }
    ctx.addToList([ref.donation]);
    try {
      await ctx.call({ method: 'POST', path: '/streamer/submit/alert/broadcast/{hash}', form: { p: ref.time, s: allow ? 1 : 2 } });
    } catch (e) {
      // 수락·거절은 서버에 반영됐다. 결과 알림만 실패해 다른 기기·알림창에는 늦게 보이거나 보이지 않을 수 있다
      if (session === ctx.session) ctx.fail(`${label}했지만 다른 기기에 결과를 알리지 못했습니다`, e);
    }
  }
}
