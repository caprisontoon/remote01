// 서버 모드: 투네애드 (광고 목록, 수동 재생·건너뛰기, 자동 재생 설정).
// 새 광고·재생 기록·사라진 광고는 웹소켓(475·463·474)으로 받는다.
// 쓰는 곳: serverBackend.ts (투네애드 공개 메서드), realtime.ts (475·463·474 패킷)
import { AD_ERROR, adFrom, adsFrom } from '../serverWidgets';
import { errText, type ServerContext, type ServerFeature } from './context';

export class Ads implements ServerFeature {
  constructor(private ctx: ServerContext) {}

  async onReload() {
    const { ctx } = this;
    const session = ctx.session;
    try {
      const ads = adsFrom(await ctx.call({ method: 'GET', path: '/service/toonadlist/{hash}' }));
      if (session === ctx.session) ctx.set({ ads });
    } catch (e) {
      if (session === ctx.session) ctx.fail('투네애드 목록을 받지 못했습니다', e);
    }
  }

  /** 웹소켓 475(새 광고)·463(재생 끝 = 기록): 목록 맨 앞에 넣는다 */
  onPacket(raw: Record<string, unknown>, finished: boolean) {
    const ad = adFrom(finished ? { ...raw, data_type: 1 } : raw);
    if (!ad) return;
    this.ctx.set((s) => ({ ads: [ad, ...s.ads.filter((a) => a.id !== ad.id)] }));
  }

  /** 웹소켓 474: 광고가 목록에서 빠졌다 */
  remove(id: string) {
    this.ctx.set((s) => ({ ads: s.ads.filter((a) => a.id !== id) }));
  }

  play(id: string) {
    const { ctx } = this;
    const ad = ctx.d.ads.find((a) => a.id === id);
    if (!ad || ad.playedAt) return;
    void (async () => {
      try {
        await this.changeState(id, true);
        ctx.toast(`광고를 재생합니다: ${ad.title}`);
        ctx.set((s) => ({ ads: s.ads.map((a) => (a.id === id ? { ...a, playedAt: Date.now(), playable: false } : a)) }));
      } catch (e) {
        ctx.toast(errText(e), 'error', 4000);
      }
    })();
  }

  skip(id: string) {
    const { ctx } = this;
    // 이미 재생한 광고는 건너뛸 수 없다 (목업과 같이 재생 전 광고만)
    const ad = ctx.d.ads.find((a) => a.id === id);
    if (!ad || ad.playedAt) return;
    void (async () => {
      try {
        await this.changeState(id, false);
        ctx.set((s) => ({ ads: s.ads.filter((a) => a.id !== id) }));
      } catch (e) {
        ctx.toast(errText(e), 'error', 4000);
      }
    })();
  }

  setAutoPlay(on: boolean) {
    const { ctx } = this;
    ctx.set({ adAutoPlay: on });
    void (async () => {
      try {
        await ctx.call({ method: 'POST', path: '/dapi/streamer/toonaad/autoplay', form: { advertise_autoplay: on ? 1 : 0, hash: '{hash}' } });
        if (!on) ctx.toast('광고 수동 재생 모드로 전환되었습니다.');
      } catch (e) {
        ctx.set({ adAutoPlay: !on });
        ctx.fail('자동 재생 설정을 바꾸지 못했습니다', e);
      }
    })();
  }

  /** 수동 재생(1)·건너뛰기(2). 본문 code가 200이 아니면 그 이유로 예외 */
  private async changeState(id: string, play: boolean) {
    const body = (await this.ctx.call({ method: 'POST', path: '/service/toonaad/manual/changed/state/{state}/{hash}', vars: { state: play ? 1 : 2 }, form: { hash: id } })) as { code?: unknown } | null;
    const code = Number(body?.code ?? 200);
    if (code !== 200) throw new Error(AD_ERROR[code] ?? (play ? '광고를 재생하지 못했습니다. 다시 시도해 주세요.' : '데이터 처리 중 문제가 발생했습니다.'));
  }
}
