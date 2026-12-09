// 서버 모드: 벽지 (기존 앱 벽지 관리창과 같은 요청).
// 벽지 창(#/wallpaper)이 보드를 불러오고, 배치를 저장하고, 방송 화면 숨김을 바꾼다.
// 후원 리스트 [벽지]로 벽지 창에 후원을 보내는 것은 base.ts(BaseBackend.registerWallpaper)가 한다.
// 쓰는 곳: serverBackend.ts (벽지 공개 메서드), realtime.ts (크리에이터 페이지에서 바꾼 벽지 디자인, 웹소켓 480)
import { closeWallpaperWindow } from '../../platform';
import { boardFrom, confFromPacket, savedItemsFrom, type WallpaperBoard, type WallpaperItem, type WallpaperSave } from '../../lib/wallpaper';
import { errText, type ServerContext, type ServerFeature } from './context';

export class Wallpaper implements ServerFeature {
  constructor(private ctx: ServerContext) {}

  /** 로그아웃하면 벽지 창도 닫는다 (다른 계정의 보드를 보여 주지 않게) */
  onLeave() {
    closeWallpaperWindow();
  }

  /** 벽지 등록: 그 후원의 이미지 관련 원본 값을 연동 기록에 남긴다 (후원별 이미지가 안 나올 때 원인 확인) */
  noteRegistered(id: string) {
    const d = this.ctx.d.donations.find((x) => x.id === id);
    if (!d) return;
    const w = d.server?.wall;
    let fields: unknown = null;
    try {
      fields = w?.fields ? JSON.parse(w.fields) : null;
    } catch {
      fields = w?.fields;
    }
    void this.ctx.srv.note?.(`벽지 등록: 알림 ${d.server?.code ?? d.kind}, extra_image=${w?.extraImage ?? '-'}, 시그니처 이미지=${w?.signatureImage ?? '-'}`, fields);
  }

  /** 크리에이터 페이지에서 벽지 디자인을 바꿈 (웹소켓 480) → 벽지 창에 반영 (기존 앱과 같이 conf만) */
  onConf(m: Record<string, unknown>) {
    const conf = confFromPacket(m);
    if (conf) this.ctx.set((s) => ({ wallpaperConf: { seq: (s.wallpaperConf?.seq ?? 0) + 1, conf } }));
  }

  async loadBoard(): Promise<WallpaperBoard | { error: string }> {
    const { ctx } = this;
    try {
      const r = await ctx.srv.call({ method: 'GET', path: '/dapi/streamer/get/wallpapers/{hash}' });
      const board = r.status < 400 ? boardFrom(r.body, ctx.siteHost) : null;
      if (!board) return { error: `벽지 정보를 받지 못했습니다. (${r.status < 400 ? serverText(r.body) : `HTTP ${r.status}`})` };
      return board;
    } catch (e) {
      return { error: `벽지 정보를 받지 못했습니다. (${errText(e)})` };
    }
  }

  async saveBoard(p: WallpaperSave): Promise<WallpaperItem[] | null> {
    try {
      const r = await this.ctx.srv.call({ method: 'POST', path: '/dapi/streamer/wallpaper/update/{hash}', form: { data: JSON.stringify(p) } });
      return r.status < 400 ? savedItemsFrom(r.body) : null;
    } catch {
      return null;
    }
  }

  async setHidden(hidden: boolean) {
    try {
      const r = await this.ctx.srv.call({ method: 'POST', path: '/dapi/streamer/wallpaper/update/visible/{hash}', form: { disabled: hidden ? 1 : 0 } });
      // 기존 앱은 응답이 있으면 성공으로 본다
      return r.status < 400 && !!r.body;
    } catch {
      return false;
    }
  }
}

/** 서버 응답에서 사람이 읽을 문구 (없으면 응답 모양) */
function serverText(b: unknown) {
  const o = b as { message?: unknown; code?: unknown } | null;
  if (o && typeof o === 'object') return `${o.code !== undefined ? `code ${String(o.code)} ` : ''}${typeof o.message === 'string' ? o.message.slice(0, 80) : ''}`.trim() || '알 수 없는 응답';
  return typeof b === 'string' ? b.slice(0, 80) : '응답 없음';
}
