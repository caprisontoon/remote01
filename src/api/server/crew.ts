// 서버 모드: 크루 후원 (통합 API + 로그인 토큰).
//
// 크루 방송 시작·종료와 점수는 웹소켓으로 오지 않는다. 그래서
//  - 10초마다 방송 여부·방송 정보를 다시 받는다 (크리에이터 페이지에서 시작·종료해도 리모컨이 알 수 있게)
//  - 크루 후원(code_ex 1600)이 오면 바로 다시 받는다 (realtime.ts → sync)
// 이 리모컨에서 시작·종료하는 동안 받은 확인 결과는 버린다(ops·busy). 그러지 않으면 요청 전 상태를 받아
// '다른 곳에서 종료되었습니다' 같은 잘못된 알림이 뜬다.
// 웹 리모컨 주소로 연결하면 로그인 토큰이 없어 크루 기능을 쓸 수 없다 (불러오기는 조용히 건너뛰고, 누르면 알린다).
// 쓰는 곳: serverBackend.ts (크루 공개 메서드, 후원 사용의 크루 켜기/끄기), realtime.ts (CREW_CONF·크루 후원 패킷)
import type { CrewState } from '../../types';
import { START_BLOCK_MESSAGE, isCrewLive, startBlockers, validateManual } from '../../lib/crew';
import { crewConfBody, crewEndResult, crewFromManage, crewLogsFrom, crewResult, crewStartBody } from '../serverWidgets';
import type { ServerCall } from '../toonaServer';
import type { ServerContext, ServerFeature } from './context';

const WATCH_MS = 10_000;

export class Crew implements ServerFeature {
  /** 방송 정보 원본 (시작 요청에 그대로 쓴다) */
  private stream: Record<string, unknown> | null = null;
  /** 크루 설정 원본 (사용 켜기/끄기 요청에 그대로 쓴다) */
  private conf: Record<string, unknown> | null = null;
  private live = false;
  /** 로그인 직후 처음 받기(load)가 끝났는지. 그 전의 확인은 '다른 곳에서 시작/종료' 알림을 띄우지 않는다 (처음 상태일 뿐) */
  private loaded = false;
  private timer?: ReturnType<typeof setInterval>;
  private syncing = false;
  /** 이 리모컨에서 방송을 시작·종료할 때마다(요청 전후) 올린다. 그 사이에 받은 확인 결과는 버린다 */
  private ops = 0;
  /** 진행 중인 시작·종료 요청 수 (요청보다 먼저 끝난 확인도 버린다) */
  private busy = 0;

  constructor(private ctx: ServerContext) {}

  onReload() {
    return this.load();
  }

  onLeave() {
    clearInterval(this.timer);
    this.live = false;
    this.loaded = false;
    this.stream = null;
    this.conf = null;
    this.ops++;
  }

  /** 웹소켓 CREW_CONF: 크리에이터 페이지에서 바꾼 크루 설정 */
  onConf(p: Record<string, unknown>) {
    this.conf = { ...(this.conf ?? {}), ...p };
    if ('isDonation' in p) this.ctx.set((s) => ({ usage: { ...s.usage, crew: !!p.isDonation } }));
  }

  /** 방송 여부·방송 정보를 다시 받는다 (10초 확인, 크루 후원 도착, [새로고침]) */
  async sync() {
    const { ctx } = this;
    if (!ctx.info?.hasToken || this.syncing) return;
    this.syncing = true;
    const op = this.ops;
    try {
      const live = await this.call({ method: 'GET', path: '/crewdonation/creator/stream/broadcast' });
      if (op !== this.ops || this.busy) return;
      const isLive = !!(live as { isLive?: unknown } | null)?.isLive;
      const was = this.live;
      this.live = isLive;
      // 처음 받기 전(위젯이 열리며 먼저 확인한 경우 등)은 바뀐 게 아니라 처음 상태이므로 알리지 않는다
      if (was !== isLive && this.loaded) {
        if (isLive) {
          ctx.set((s) => ({ crew: { ...s.crew, result: undefined } }));
          ctx.toast('크루 방송이 시작되었습니다. (크리에이터 페이지 등 다른 곳에서 시작)');
        } else {
          ctx.set((s) => ({ crew: { ...s.crew, liveSince: undefined } }));
          ctx.toast('크루 방송이 종료되었습니다. (크리에이터 페이지 등 다른 곳에서 종료)');
        }
      }
      await this.loadManage();
    } catch {
      /* 다음 확인 때 다시 받는다 */
    } finally {
      this.syncing = false;
    }
  }

  start() {
    const { ctx } = this;
    if (!this.ready()) return;
    const blocks = startBlockers({ usageMaster: ctx.d.usageMaster, usageCrew: ctx.d.usage.crew, crew: ctx.d.crew });
    if (blocks.length) return ctx.toast(START_BLOCK_MESSAGE[blocks[0]], 'error');
    if (!this.stream) return ctx.toast('크리에이터 페이지 > 위젯 > 크루 후원에서 방송 정보를 먼저 설정해 주세요.', 'error', 5000);
    const members = ctx.d.crew.members.filter((m) => m.joined).map((m) => m.id);
    const session = ctx.session;
    void (async () => {
      try {
        await this.request({ method: 'POST', path: '/crewdonation/creator/stream/broadcast', json: crewStartBody(this.stream!, members) });
        if (session !== ctx.session) return;
        this.live = true;
        ctx.set((s) => ({ crew: { ...s.crew, liveSince: Date.now(), result: undefined, totalCash: 0, logs: [] } }));
        await this.loadManage();
        if (session !== ctx.session) return;
        this.watch();
      } catch (e) {
        if (session === ctx.session) ctx.fail('크루 방송을 시작하지 못했습니다', e);
      }
    })();
  }

  end() {
    if (!this.ready() || !isCrewLive(this.ctx.d.crew)) return;
    void this.finish();
  }

  adjust(memberId: string, field: 'score' | 'contribution', delta: number) {
    const { ctx } = this;
    if (!this.ready()) return;
    const c = ctx.d.crew;
    const m = c.members.find((x) => x.id === memberId);
    if (!m || !isCrewLive(c) || !this.stream) return ctx.toast('방송 중에만 수정할 수 있습니다.', 'error');
    const check = validateManual(field, m[field], delta < 0 ? -1 : 1, String(Math.abs(delta)));
    if (!check.ok) return ctx.toast(check.error, 'error');
    void (async () => {
      try {
        await this.call({
          method: 'PUT',
          path: '/crewdonation/creator/stream/adjust/{member}',
          vars: { member: memberId },
          json: { streamId: this.stream!.streamId, adjustTarget: field === 'score' ? 'SCORE' : 'CONTRIBUTION', adjustAmount: Math.abs(delta), type: delta < 0 ? 'MINUS' : 'PLUS' },
        });
        await this.loadManage();
        ctx.toast('반영되었습니다.');
      } catch (e) {
        ctx.fail('점수를 수정하지 못했습니다', e);
      }
    })();
  }

  /** 크루 후원 켜기/끄기: 크루 설정(isDonation)을 바꾼다. 방송 중에 끄면 방송을 먼저 끝낸다 (화면에서 확인을 받는다) */
  async switchUse(on: boolean) {
    const { ctx } = this;
    if (!this.ready()) return;
    const session = ctx.session;
    ctx.set((s) => ({ usage: { ...s.usage, crew: on } }));
    try {
      if (!on && this.live) {
        if (!(await this.finish())) throw new Error('방송 종료 실패');
        await new Promise((r) => setTimeout(r, 500));
      }
      await this.call({ method: 'PUT', path: '/crewdonation/creator/conf', json: crewConfBody(this.conf, on) });
      if (this.conf) this.conf = { ...this.conf, isDonation: on };
    } catch (e) {
      if (session !== ctx.session) return;
      ctx.set((s) => ({ usage: { ...s.usage, crew: !on } }));
      ctx.fail('크루 후원 사용을 바꾸지 못했습니다', e);
    }
  }

  // ------------------------------------------------------------------ 받기

  private async load() {
    const { ctx } = this;
    if (!ctx.info?.hasToken) return;
    const session = ctx.session;
    try {
      const [live, conf] = await Promise.all([
        this.call({ method: 'GET', path: '/crewdonation/creator/stream/broadcast' }),
        this.call({ method: 'GET', path: '/crewdonation/creator/conf' }),
      ]);
      if (session !== ctx.session) return;
      this.live = !!(live as { isLive?: unknown } | null)?.isLive;
      this.loaded = true;
      this.conf = (conf as Record<string, unknown> | null) ?? null;
      if (this.conf && 'isDonation' in this.conf) ctx.set((s) => ({ usage: { ...s.usage, crew: !!this.conf?.isDonation } }));
      await this.loadManage();
      // 로그아웃 뒤 끝난 요청이 10초 확인 타이머를 다시 켜지 않게
      if (session !== ctx.session) return;
      this.watch();
    } catch (e) {
      if (session === ctx.session) ctx.fail('크루 후원 정보를 받지 못했습니다', e);
    }
  }

  /** 방송 중이 아니어도 10초마다 방송 여부와 방송 정보를 다시 받는다 (기존 앱은 크루 창을 열 때마다 다시 받았다) */
  private watch() {
    clearInterval(this.timer);
    this.timer = setInterval(() => void this.sync(), WATCH_MS);
  }

  private async loadManage() {
    const { ctx } = this;
    const session = ctx.session;
    const r = (await this.call({ method: 'GET', path: '/crewdonation/creator/stream/manage' })) as { streamInfo?: Record<string, unknown> | null } | null;
    if (session !== ctx.session) return;
    this.stream = r?.streamInfo ?? null;
    let crew: CrewState = crewFromManage(r, ctx.d.crew, this.live);
    if (this.live && this.stream?.streamId !== undefined) {
      try {
        const h = await this.call({ method: 'GET', path: '/crewdonation/creator/stream/adjust/history/{stream}?pageNo=1&pageSize=100', vars: { stream: String(this.stream.streamId) } });
        crew = { ...crew, logs: crewLogsFrom(h, crew.members) };
      } catch {
        /* 내역 없이 둔다 */
      }
    }
    if (session !== ctx.session) return;
    ctx.set({ crew });
  }

  // ------------------------------------------------------------------ 요청

  /** 크루 조작 전 확인: 로그인 토큰이 없으면 누를 때마다 알린다 (불러오기는 조용히 건너뛴다) */
  private ready(): boolean {
    if (this.ctx.info?.hasToken) return true;
    this.ctx.toast('크루 후원은 [투네이션 로그인]으로 연결해야 사용할 수 있습니다. (웹 리모컨 주소 연결에는 로그인 토큰이 없습니다)', 'error', 6000);
    return false;
  }

  /** 통합 API 요청 (응답 봉투 {statusCode, result}에서 result만) */
  private call(c: Omit<ServerCall, 'base'>) {
    return this.ctx.call({ ...c, base: 'api' }).catch((e: unknown) => {
      // 토큰이 만료됐는데 새로 받지도 못함 (로그인 세션까지 만료) → 다시 로그인 안내
      if (e instanceof Error && e.message === 'HTTP 401') throw new Error('로그인이 만료되었습니다. 로그아웃 후 [투네이션 로그인]으로 다시 로그인해 주세요.');
      throw e;
    }).then((body) => {
      const r = crewResult(body);
      if (r.status === 401) throw new Error('로그인이 만료되었습니다. 다시 로그인해 주세요.');
      if (r.status && r.status !== 200) throw new Error(`응답 코드 ${r.status}`);
      return r.result;
    });
  }

  /** 방송 시작·종료 요청: 요청 중이거나 요청 중에 시작한 확인(sync)의 결과를 버린다 ('다른 곳에서 종료' 오알림 방지) */
  private async request(c: Omit<ServerCall, 'base'>) {
    this.ops++;
    this.busy++;
    try {
      return await this.call(c);
    } finally {
      this.busy--;
      this.ops++;
    }
  }

  private async finish() {
    const { ctx } = this;
    const session = ctx.session;
    try {
      const result = await this.request({ method: 'DELETE', path: '/crewdonation/creator/stream/broadcast' });
      if (session !== ctx.session) return false;
      this.live = false;
      this.watch();
      ctx.set((s) => ({ crew: { ...s.crew, liveSince: undefined, result: crewEndResult(result, s.crew) } }));
      return true;
    } catch (e) {
      if (session === ctx.session) ctx.fail('크루 방송을 종료하지 못했습니다', e);
      return false;
    }
  }
}
