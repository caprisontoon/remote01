// 서버 모드: 로그인 직후 한 번 띄우는 시작 팝업 (기존 앱과 같은 요청).
//  - 광고 팝업(관리자 배너, p34)
//  - 투네애드 약관 동의
//  - 기프트 도착(배송) 안내
// 팝업을 닫는 동작 자체(오늘 하루 보지 않기 저장 등)는 base.ts(BaseBackend)가 하고, 서버에 알릴 것만 여기서 보낸다.
// 쓰는 곳: serverBackend.ts (로그인 후 show, 약관 동의·기프트 닫기)
import { AD_HIDDEN_KEY, AD_TERMS_HIDDEN_KEY, readSettings } from '../localStore';
import { adTermsMessage } from '../base';
import { bannersFrom } from '../toonaServer';
import type { ServerContext } from './context';

export class StartupPopups {
  constructor(private ctx: ServerContext) {}

  /** 광고 팝업(관리자 배너) · 투네애드 약관 동의 · 기프트 도착 — 로그인 직후 한 번 */
  async show() {
    const session = this.ctx.session;
    await Promise.allSettled([this.loadBanners(session), this.loadAdTerms(session), this.loadDelivery(session)]);
  }

  /** 투네애드 약관 동의(true)/거절(false). 실패하면 팝업을 그대로 둔다 */
  async answerAdTerms(agree: boolean) {
    const { ctx } = this;
    const r = (await ctx.srv.toonaAdAgree?.(agree)) ?? { ok: false, error: '지원하지 않는 버전' };
    if (!r.ok) {
      void ctx.srv.note?.(`투네애드 약관 ${agree ? '동의' : '거절'} 실패: ${r.error ?? ''}`);
      return { ok: false, message: '투네애드 서비스 약관 동의에 실패하였습니다. 다시 시도해주세요.' };
    }
    // 기존 앱: 닫힌 뒤 알림 설정도 바꾼다 (결과는 기록만)
    void ctx.srv.call({ method: 'GET', path: '/service/toonaad/alert/change/{hash}/{agree}', vars: { agree: agree ? '1' : '0' } }).catch(() => undefined);
    ctx.set((s) => ({ startup: { ...s.startup, adTerms: false } }));
    return { ok: true, message: adTermsMessage(agree) };
  }

  /** 기프트 도착 팝업 '오늘 하루·7일 동안 열지 않음'을 서버에 저장한다 */
  blockDelivery(blockDays: 0 | 1 | 7) {
    if (!blockDays) return;
    const path = '/streamer/popup/v1/set/popup_block/{hash}?popup_type=5&block_days={days}';
    void this.ctx.srv.call({ method: 'GET', path, vars: { days: String(blockDays) } }).catch(() => undefined);
  }

  /** 언어 설정 (기존 앱: 배너 영역 이름, 기프트 도착 팝업은 한국어일 때만) */
  private lang(): string {
    return String(readSettings().language ?? 'ko');
  }

  /** GET /dapi/service/banner/get/list → {code:200, data:{그룹:[{image_path, banner_link}]}} (p34 광고 팝업) */
  private async loadBanners(session: number) {
    const { ctx } = this;
    if (Number(localStorage.getItem(AD_HIDDEN_KEY) ?? 0) > Date.now()) return;
    const area = this.lang() === 'ko' ? 'streamer_controller' : 'streamer_controller_eng';
    const r = await ctx.srv.call({ method: 'GET', path: '/dapi/service/banner/get/list?area_name={area}', vars: { area } });
    if (session !== ctx.session) return;
    const banners = bannersFrom(r.body);
    if (banners.length) ctx.set((s) => ({ banners, session: { ...s.session, showAd: true } }));
  }

  /** GET /service/advertise/terms/popup/{hash} → {popup:true}이면 투네애드 약관 동의 팝업 ('오늘 하루 열지 않음'이면 건너뜀) */
  private async loadAdTerms(session: number) {
    const { ctx } = this;
    if (Number(localStorage.getItem(AD_TERMS_HIDDEN_KEY) ?? 0) > Date.now()) return;
    const r = await ctx.srv.call({ method: 'GET', path: '/service/advertise/terms/popup/{hash}' });
    if (session !== ctx.session) return;
    if ((r.body as { popup?: unknown } | null)?.popup === true) ctx.set((s) => ({ startup: { ...s.startup, adTerms: true } }));
  }

  /** 기프트 도착 팝업: 미사용 아이템 > 0, 한국어, 서버의 보지 않기 기간이 아닐 때 (popup_type 5) */
  private async loadDelivery(session: number) {
    const { ctx } = this;
    if (this.lang() !== 'ko') return;
    const num = async (path: string) => {
      const r = await ctx.srv.call({ method: 'GET', path });
      return typeof r.body === 'number' ? r.body : null;
    };
    const ready = await num('/streamer/inventory/delivery/ready/{hash}');
    if (!ready || ready <= 0) return;
    const [expire, review, block] = await Promise.all([
      num('/streamer/expire_warn/{hash}'),
      num('/streamer/inventory/review/writeable/{hash}'),
      ctx.srv.call({ method: 'GET', path: '/streamer/popup/v1/check/block_period/{hash}?popup_type=5' }),
    ]);
    // 기존 앱: 본문 code가 200 또는 401이면 띄운다 (401 = 보지 않기 기록 없음으로 보임)
    const code = Number((block.body as { code?: unknown } | null)?.code);
    if (session !== ctx.session || (code !== 200 && code !== 401)) return;
    ctx.set((s) => ({ startup: { ...s.startup, delivery: { ready, expire: expire ?? 0, review: review ?? 0, inventoryUrl: `${ctx.siteHost}/streamer/inventory` } } }));
  }
}
