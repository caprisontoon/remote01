// 서버 모드: 공지와 알림(종) 목록.
// 기존 앱과 같이 GET /service/notice로 받는다. 첫 공지 = 상단 공지 바, 전체 = 알림(종) 목록. 10분마다 다시 받는다.
// 읽은 공지는 이 PC에 저장해 앱을 다시 켜도 읽음 표시가 남는다.
// 쓰는 곳: serverBackend.ts (다시 받기·알림 읽음)
import { READ_NOTICES_KEY } from '../localStore';
import { noticesFrom } from '../toonaServer';
import type { ServerContext, ServerFeature } from './context';

const RELOAD_MS = 10 * 60_000;

export class Notices implements ServerFeature {
  /** 읽은 공지 (이 PC에 저장해 다시 켜도 유지) */
  private read = loadReadNotices();
  private timer?: ReturnType<typeof setInterval>;

  constructor(private ctx: ServerContext) {}

  onReload() {
    return this.load();
  }

  onLeave() {
    clearInterval(this.timer);
  }

  /** 읽음으로 기록한다 (화면의 읽음 표시는 BaseBackend.readAlarm이 바꾼다) */
  markRead(ids: string[]) {
    for (const id of ids) this.read.add(id);
    saveReadNotices(this.read);
  }

  private async load() {
    const { ctx } = this;
    clearInterval(this.timer);
    this.timer = setInterval(() => void this.load(), RELOAD_MS);
    const session = ctx.session;
    try {
      const r = await ctx.srv.fetch('notice');
      if (session !== ctx.session || r.status >= 400) return;
      const list = noticesFrom(r.body, ctx.siteHost);
      if (!list.length) return;
      const top = list[0];
      ctx.set({
        notice: { text: top.title, url: top.url || undefined },
        alarms: list.map((n) => ({ id: n.id, title: n.title, url: n.url, createdAt: n.createdAt, read: this.read.has(n.id) })),
      });
    } catch {
      /* 공지가 없어도 리모컨은 쓴다 (연결 안내를 그대로 둔다) */
    }
  }
}

function loadReadNotices(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(READ_NOTICES_KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.map(String) : []);
  } catch {
    return new Set();
  }
}

function saveReadNotices(s: Set<string>) {
  try {
    // 오래된 것부터 버려 크기를 제한한다
    localStorage.setItem(READ_NOTICES_KEY, JSON.stringify([...s].slice(-300)));
  } catch {
    /* 저장 실패는 무시 */
  }
}
