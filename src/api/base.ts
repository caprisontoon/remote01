// 백엔드 공통 바탕 (BaseBackend): 목업(mock.ts)과 서버(serverBackend.ts)가 함께 쓰는 것만 둔다.
//  - 상태 읽기·쓰기(d, set), 토스트, 후원 리스트에 넣기(같은 후원 한 줄·탭별 최대 개수)
//  - 1초 타이머: 투표 예약 시작·마감 표시 (서버 모드도 서버 패킷이 오기 전에 화면을 맞춘다)
//  - 서버에 보낼 것이 없는, 이 기기 화면만 바꾸는 동작 (알림 읽음, 팝업 닫기, 벽지 창 보내기 등)
// 가상 후원·재생 흉내·데모 데이터 같은 목업 전용 동작은 여기에 넣지 않는다 (서버 모드로 새어 나가지 않게).
// 새 동작이 두 모드에서 똑같이 "이 기기 상태만" 바꾸면 여기에, 서버 요청이 필요하면 각 백엔드에 둔다.
import type { Donation } from '../types';
import type { RemoteData } from '../state/data';
import type { Store } from '../state/store';
import { LIST_LIMIT, tabOf } from '../lib/donation';
import { entryFromDonation } from '../lib/wallpaper';
import { openWallpaperWindow } from '../platform';
import { AD_HIDDEN_KEY, AD_TERMS_HIDDEN_KEY, nextMidnight, safeSet } from './localStore';

export abstract class BaseBackend {
  /** start()가 켠 반복 타이머 (stop()이 모두 끈다) */
  protected timers: ReturnType<typeof setInterval>[] = [];
  private toastSeq = 1;

  constructor(protected store: Store<RemoteData>) {}

  protected get d() {
    return this.store.get();
  }
  protected set(patch: Partial<RemoteData> | ((s: RemoteData) => Partial<RemoteData>)) {
    this.store.set(patch);
  }
  protected setPhase(phase: RemoteData['session']['phase']) {
    this.set((s) => ({ session: { ...s.session, phase } }));
  }

  /** 앱을 켤 때 한 번 (state/app.ts). remembered = '로그인 상태 유지'를 켜 두었는지 */
  abstract boot(remembered: boolean): void;
  abstract logout(): void;

  // ------------------------------------------------------------------ 반복 타이머

  /** 로그인하면 켠다. 이미 켜져 있으면 그대로 둔다 */
  protected start() {
    if (this.timers.length) return;
    this.timers.push(setInterval(() => this.tick(), 1000));
  }

  protected stop() {
    this.timers.forEach(clearInterval);
    this.timers = [];
  }

  /** 1초마다 */
  protected tick() {
    this.tickVote(Date.now());
  }

  /** 예약한 투표가 시작 시각이 되면 진행 중으로, 진행 중인 투표가 끝 시각이 되면 끝으로 바꾼다 */
  protected tickVote(now: number) {
    const v = this.d.vote;
    if (v.status === 'reserved' && v.reservedAt && now >= v.reservedAt) {
      this.set({ vote: { ...v, status: 'running', startedAt: now, endsAt: now + (v.remainingMs ?? 60_000), reservedAt: undefined, remainingMs: undefined } });
    } else if (v.status === 'running' && v.endsAt && now >= v.endsAt) {
      this.set({ vote: { status: 'idle' } });
      this.toast('투표가 종료되었습니다.');
    }
  }

  // ------------------------------------------------------------------ 후원 리스트

  /**
   * 리스트에 추가한다. 탭별 최근 100건만 유지 (p41 ③). 이미 있는 id는 다시 넣지 않는다.
   * 새로 넣은 후원과 그 탭의 미확인 수를 올리고, 실제로 넣은 후원을 돌려준다.
   */
  protected addToList(items: Donation[]): Donation[] {
    // 같은 후원이 웹소켓·HTTP 응답·결과 패킷으로 두 번 와도 한 줄만 둔다
    const have = new Set(this.d.donations.map((d) => d.id));
    const fresh: Donation[] = [];
    for (const d of items) {
      if (have.has(d.id)) continue;
      have.add(d.id);
      fresh.push(d);
    }
    if (!fresh.length) return fresh;
    const tab = tabOf(fresh[0].kind);
    this.set((s) => ({ donations: keepPerTab([...fresh, ...s.donations]), unseen: { ...s.unseen, [tab]: s.unseen[tab] + fresh.length } }));
    return fresh;
  }

  markSeen(tab: 'all' | 'game' | 'draw') {
    if (this.d.unseen[tab] === 0) return;
    this.set((s) => ({ unseen: { ...s.unseen, [tab]: 0 } }));
  }

  /** 기존 알림창 키 연동(설정 > 실시간 후원 받기)의 연결 상태 */
  setLiveStatus(live: RemoteData['live']) {
    this.set({ live });
  }

  /** 기존 알림창 키 연동으로 받은 후원 */
  ingestLive(d: Donation) {
    this.addToList([d]);
  }

  // ------------------------------------------------------------------ 벽지 창

  /** 후원 리스트 [벽지]: 벽지 창을 열고 후원을 보낸다 (저장은 벽지 창의 [저장]) */
  registerWallpaper(id: string) {
    const d = this.d.donations.find((x) => x.id === id);
    const entry = d && entryFromDonation(d);
    if (!entry) return this.toast('이 후원은 벽지에 추가할 수 없습니다.', 'error');
    this.set((s) => ({ wallpaperInbox: [...s.wallpaperInbox, entry] }));
    openWallpaperWindow();
  }

  takeWallpaperInbox(keys: string[]) {
    this.set((s) => ({ wallpaperInbox: s.wallpaperInbox.filter((e) => !keys.includes(e.key)) }));
  }

  // ------------------------------------------------------------------ 공지 · 알림(종) · 시작 팝업

  setNotice(notice: RemoteData['notice']) {
    this.set({ notice });
  }

  readAlarm(id: string) {
    this.set((s) => ({ alarms: s.alarms.map((a) => (a.id === id ? { ...a, read: true } : a)) }));
  }
  readAllAlarms() {
    this.set((s) => ({ alarms: s.alarms.map((a) => ({ ...a, read: true })) }));
  }

  dismissAd(hideToday: boolean) {
    if (hideToday) safeSet(AD_HIDDEN_KEY, String(nextMidnight()));
    this.set((s) => ({ session: { ...s.session, showAd: false } }));
  }

  closeAdTerms(hideToday: boolean) {
    if (hideToday) safeSet(AD_TERMS_HIDDEN_KEY, String(nextMidnight()));
    this.set((s) => ({ startup: { ...s.startup, adTerms: false } }));
  }

  closeDelivery(_blockDays: 0 | 1 | 7) {
    this.set((s) => ({ startup: { ...s.startup, delivery: null } }));
  }

  /** 이용 정지 화면에서 로그아웃 */
  leaveSuspended() {
    this.set((s) => ({ session: { ...s.session, suspended: undefined } }));
    this.logout();
  }

  // ------------------------------------------------------------------ 크루 결과 화면

  closeCrewResult() {
    this.set((s) => ({ crew: { ...s.crew, result: undefined } }));
  }

  // ------------------------------------------------------------------ 토스트

  toast(message: string, tone: 'info' | 'error' = 'info', durationMs = 2500) {
    const id = this.toastSeq++;
    this.set((s) => ({ toasts: [...s.toasts, { id, message, tone, durationMs }] }));
    setTimeout(() => this.dismissToast(id), durationMs);
  }
  dismissToast(id: number) {
    this.set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  }
}

/** 최근 순으로 정렬해 탭(전체·게임·뽑기)마다 최대 LIST_LIMIT건만 남긴다 */
export function keepPerTab(items: Donation[]): Donation[] {
  const count = { all: 0, game: 0, draw: 0 };
  const kept: Donation[] = [];
  for (const d of [...items].sort((a, b) => b.createdAt - a.createdAt)) {
    const t = tabOf(d.kind);
    if (count[t] < LIST_LIMIT) {
      kept.push(d);
      count[t]++;
    }
  }
  return kept;
}

/** 동의·거절 결과 문구 (기존 앱 toonad-agree-success / -reject) */
export function adTermsMessage(agree: boolean, at = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  const t = `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())} ${p(at.getHours())}:${p(at.getMinutes())}:${p(at.getSeconds())}`;
  return agree ? `투네애드 서비스 약관에 동의하셨습니다: 동의 일시 ${t}` : `투네애드 서비스 약관에 비동의하셨습니다: 비동의 일시 ${t}`;
}
