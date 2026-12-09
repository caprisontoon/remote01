// 투네이션 서버(개발 서버) 연동 백엔드 (ServerBackend). 설치형에서 데이터 연결을 '투네이션 서버'로 고르면 state/app.ts가 만든다.
//
// 이 파일은 세 가지만 한다:
//   1) 로그인 흐름: 앱 시작(boot) → 로그인 → 서버에서 받기(reload) → 로그아웃(leave)
//   2) 기능 모듈(server/*.ts) 만들기와 연결 — 기능별 상태·요청·웹소켓 처리는 각 파일에 있다
//   3) 화면이 부르는 공개 메서드(RemoteBackend, api.xxx)를 알맞은 기능 모듈로 넘기기
// 두 모드가 함께 쓰는 "이 기기 상태만 바꾸는" 동작(알림 읽음, 팝업 닫기, 토스트 등)은 base.ts(BaseBackend)에 있다.
// 목업 동작(가상 후원, 재생 흉내 타이머 등)은 물려받지 않는다.
//
// 기능 모듈 목록 (server/)
//   context.ts   기능 모듈이 함께 쓰는 연결 고리 (상태·토스트·서버 요청·로그인 세션 번호)
//   realtime.ts  실시간 이벤트를 기능 모듈로 나눠 보내기, 실시간 후원 받기
//   donations.ts 후원 리스트 (알림 목록·차단 목록·다시 재생·차단)
//   controls.ts  퀵 제어·볼륨·후원 사용·알림 설정·영상 설정 (+ 다른 기기에서 바뀐 설정)
//   playing.ts   재생 중인 후원 표시 (보이지 않는 통합 알림창 싱크)
//   pending.ts   대기 중인 후원 (퀘스트·럭키박스·플레이·영상·그림)
//   vote.ts · crew.ts · draw.ts · games.ts · ads.ts · emojis.ts   위젯별 기능
//   notices.ts   공지·알림(종)   startup.ts 시작 팝업   wallpaper.ts 벽지   chat.ts 방송 채팅
//
// 새 서버 기능을 더하려면: server/에 파일 하나(ServerFeature 구현) → 아래 생성자에서 만들고 features에 넣기
// → 공개 메서드가 있으면 이 파일 아래쪽에서 넘기기 → 웹소켓 패킷을 받으면 realtime.ts에 한 줄.
import type { DrawSearchQuery, DrawSearchResult, RemoteBackend } from './backend';
import { BaseBackend } from './base';
import type { LoginMethodId, PasswordLoginInput } from '../platform';
import type { RemoteData } from '../state/data';
import type { Store } from '../state/store';
import type { AlertKey, CrewState, Donation, DrawingPoint, QuickKind, UsageKey, VolumeKey, VoteForm } from '../types';
import type { WallpaperBoard, WallpaperItem, WallpaperSave } from '../lib/wallpaper';
import { isProductionHost } from './toonaServer';
import { ServerContext, type Server, type ServerFeature } from './server/context';
import { Ads } from './server/ads';
import { LiveChat } from './server/chat';
import { Controls } from './server/controls';
import { Crew } from './server/crew';
import { DonationList } from './server/donations';
import { Draws } from './server/draw';
import { Emojis } from './server/emojis';
import { Games } from './server/games';
import { Notices } from './server/notices';
import { Pending } from './server/pending';
import { AlertboxSync } from './server/playing';
import { Realtime } from './server/realtime';
import { StartupPopups } from './server/startup';
import { Votes } from './server/vote';
import { Wallpaper } from './server/wallpaper';

export class ServerBackend extends BaseBackend implements RemoteBackend {
  private readonly ctx: ServerContext;
  private offEvent?: () => void;

  // 기능 모듈 (server/*.ts)
  private readonly notices: Notices;
  private readonly vote: Votes;
  private readonly pending: Pending;
  private readonly draw: Draws;
  private readonly ads: Ads;
  private readonly crew: Crew;
  private readonly games: Games;
  private readonly emojis: Emojis;
  private readonly controls: Controls;
  private readonly playing: AlertboxSync;
  private readonly chat: LiveChat;
  private readonly startup: StartupPopups;
  private readonly wallpaper: Wallpaper;
  private readonly list: DonationList;
  private readonly realtime: Realtime;
  /** 로그인 흐름(onEnter·onReload·onLeave)에 끼어드는 기능. 이 순서대로 불린다 (onReload = 서버에 요청하는 순서) */
  private readonly features: ServerFeature[];

  constructor(store: Store<RemoteData>, srv: Server) {
    super(store);
    const ctx = (this.ctx = new ServerContext(srv, store, {
      toast: (message, tone, durationMs) => this.toast(message, tone, durationMs),
      addToList: (items) => this.addToList(items),
    }));
    this.notices = new Notices(ctx);
    this.vote = new Votes(ctx);
    this.pending = new Pending(ctx);
    this.draw = new Draws(ctx);
    this.ads = new Ads(ctx);
    this.crew = new Crew(ctx);
    this.games = new Games(ctx);
    this.emojis = new Emojis(ctx);
    this.controls = new Controls(ctx);
    this.playing = new AlertboxSync(ctx);
    this.chat = new LiveChat(ctx);
    this.startup = new StartupPopups(ctx);
    this.wallpaper = new Wallpaper(ctx);
    this.list = new DonationList(ctx, { vote: this.vote, draw: this.draw, games: this.games });
    this.realtime = new Realtime(ctx, {
      ads: this.ads,
      chat: this.chat,
      controls: this.controls,
      crew: this.crew,
      draw: this.draw,
      games: this.games,
      pending: this.pending,
      playing: this.playing,
      vote: this.vote,
      wallpaper: this.wallpaper,
      leave: (message) => this.leave(message),
      reload: () => this.reload(),
    });
    this.features = [this.notices, this.vote, this.pending, this.draw, this.ads, this.crew, this.games, this.emojis, this.controls, this.playing, this.chat, this.wallpaper, this.realtime];
  }

  /** 리스트에 넣은 순번을 기록한다 (HTTP 목록과 합칠 때 더 새로운 것을 남긴다) */
  protected override addToList(items: Donation[]): Donation[] {
    for (const d of items) this.ctx.touches.touch(d.id);
    return super.addToList(items);
  }

  // ------------------------------------------------------------------ 로그인 흐름

  boot() {
    const { ctx } = this;
    this.offEvent?.();
    this.offEvent = ctx.srv.onEvent((ev) => this.realtime.handle(ev));
    const session = ctx.session;
    void (async () => {
      const info = await ctx.srv.info();
      if (session !== ctx.session) return;
      ctx.info = info;
      if (info.loggedIn) await this.enterServer();
      else this.setPhase('login');
    })();
  }

  /** 로그인 방식(web·controller·password)은 설치형 쪽 electron/server/login/ 에 하나씩 있다 */
  async serverLogin(kind: LoginMethodId, value?: string | PasswordLoginInput) {
    const { srv } = this.ctx;
    const r = await srv.login(kind, value);
    if (r.ok) await this.enterServer();
    return r;
  }

  async login() {
    // 서버 모드의 로그인은 투네이션 웹 로그인 창으로 한다 (Entry의 서버 로그인 화면)
    return { ok: false as const, reason: 'failed' as const };
  }
  async loginWithSns() {
    const r = await this.serverLogin('web');
    return r.ok ? { ok: true as const } : { ok: false as const, reason: 'failed' as const };
  }

  logout() {
    void this.ctx.srv.logout();
    this.leave();
  }

  // 서버 모드는 계정 선택·업데이트·점검 화면으로 가지 않는다 (목업의 관리자 웹 흉내 화면). 화면이 생기면 여기서 구현한다
  selectAccount(_accountId: string) {}
  installUpdate() {}
  retryMaintenance() {}

  async serverReload() {
    const session = this.ctx.session;
    await this.reload();
    // 받는 사이 로그아웃했으면 알리지 않는다
    if (session === this.ctx.session) this.toast('서버에서 다시 받았습니다.');
  }

  /** 로그아웃·강제 로그아웃: 진행 중인 요청이 끝나도 알림창·공지 타이머·채팅을 다시 켜지 않게 세션 번호를 올린다 */
  private leave(message?: string) {
    const { ctx } = this;
    ctx.session++;
    for (const f of this.features) f.onLeave?.();
    this.stop();
    // 다음 로그인(다른 계정일 수 있다)으로 넘어가지 않게 비운다
    ctx.info = null;
    ctx.touches.clear();
    this.set((s) => ({ session: { ...s.session, phase: 'login', user: undefined, showAd: false }, live: { state: 'off' }, donations: [], playingIds: [] }));
    if (message) this.toast(message, 'error', 4000);
  }

  private async enterServer() {
    const { ctx } = this;
    const session = ctx.session;
    // 연결된 방송 채널(채팅용)을 받아 둔다
    await ctx.srv.refreshChannels().catch(() => undefined);
    const info = await ctx.srv.info();
    if (session !== ctx.session) return;
    ctx.info = info;
    const host = new URL(info.host).host;
    const how = info.method === 'apikey' ? 'API 키' : info.method === 'controller' ? '웹 리모컨 주소' : info.method === 'password' ? '아이디 로그인' : '웹 로그인';
    const prod = isProductionHost(info.host);
    this.set((s) => ({
      session: { ...s.session, phase: 'ready', user: { nickname: info.linktag || '투네이션 계정', loginMethod: `${host} · ${how}` }, showAd: false },
      notice: prod
        ? { text: `[운영 서버] ${host}에 연결되었습니다. 일시정지·볼륨·후원 사용 등 조작이 실제 방송에 바로 반영됩니다.` }
        : { text: `투네이션 서버(${host})에 연결되었습니다. 공지를 받는 중입니다.` },
      // 가상 데이터는 비우고 서버에서 받는다
      donations: [],
      pending: [],
      playingIds: [],
      unseen: { all: 0, game: 0, draw: 0 },
      alarms: [],
      banners: [],
      startup: { adTerms: false, delivery: null },
      ads: [],
      chat: [],
      drawBoards: [],
      vote: { status: 'idle' },
      votePresets: [],
      crew: emptyCrew(),
      live: { state: 'connecting' },
    }));
    for (const f of this.features) f.onEnter?.();
    ctx.touches.clear();
    // 공통 1초 타이머 (투표 예약 시작·마감 표시). 가상 후원·대기 후원·채팅은 만들지 않는다
    this.start();
    await this.reload();
    if (session !== ctx.session) return;
    // 보이지 않는 알림창·시작 팝업은 로그인마다 한 번만 (다시 받기마다 열면 알림창이 처음부터 다시 받아 받은 시각이 어긋나고 팝업이 또 뜬다).
    // 알림창 주소를 바꾸면 설정 화면이 직접 다시 연다
    this.playing.start();
    void this.startup.show();
    void ctx.srv.connect();
    this.chat.start();
  }

  /** 알림 목록·리모컨 설정·차단 목록을 다시 받고, 각 기능(features)도 다시 받게 한다 */
  private async reload() {
    const { ctx } = this;
    const session = ctx.session;
    const since = ctx.touches.now;
    const [list, conf, blocks] = await Promise.allSettled([ctx.srv.fetch('alertList'), ctx.srv.fetch('remoteConfig'), ctx.srv.fetch('blockList')]);
    if (session !== ctx.session) return;
    this.list.applyList(list, since);
    this.controls.applyConfig(conf);
    for (const f of this.features) void f.onReload?.();
    this.list.applyBlocks(blocks);
  }

  // ------------------------------------------------------------------ 공개 메서드 → 기능 모듈

  // 시작 팝업 · 알림(종)
  answerAdTerms(agree: boolean) {
    return this.startup.answerAdTerms(agree);
  }
  override closeDelivery(blockDays: 0 | 1 | 7) {
    this.startup.blockDelivery(blockDays);
    super.closeDelivery(blockDays);
  }
  override readAlarm(id: string) {
    this.notices.markRead([id]);
    super.readAlarm(id);
  }
  override readAllAlarms() {
    this.notices.markRead(this.d.alarms.map((a) => a.id));
    super.readAllAlarms();
  }

  // 후원 리스트
  replay(id: string) {
    this.list.replay(id);
  }
  block(donorId: string) {
    this.list.block(donorId);
  }
  unblock(donorId: string) {
    this.list.unblock(donorId);
  }
  completeDraws(ids: string[]) {
    this.draw.complete(ids);
  }
  searchDraws(q: DrawSearchQuery): Promise<DrawSearchResult> {
    return this.draw.search(q);
  }

  // 벽지
  override registerWallpaper(id: string) {
    this.wallpaper.noteRegistered(id);
    super.registerWallpaper(id);
  }
  loadWallpaper(): Promise<WallpaperBoard | { error: string }> {
    return this.wallpaper.loadBoard();
  }
  saveWallpaper(p: WallpaperSave): Promise<WallpaperItem[] | null> {
    return this.wallpaper.saveBoard(p);
  }
  setWallpaperHidden(hidden: boolean) {
    return this.wallpaper.setHidden(hidden);
  }

  // 퀵 제어 · 제어 위젯
  togglePause(kind: QuickKind) {
    this.controls.togglePause(kind);
  }
  skip(kind: QuickKind) {
    this.controls.skip(kind);
  }
  setVolume(key: VolumeKey, value: number) {
    this.controls.setVolume(key, value);
  }
  setUsageMaster(on: boolean) {
    this.controls.setUsageMaster(on);
  }
  setUsage(key: UsageKey, on: boolean) {
    // 크루 후원은 크루 설정 API로 바꾼다 (기존 앱과 같다)
    if (key === 'crew') return void this.crew.switchUse(on);
    this.controls.setUsage(key, on);
  }
  setAlert(key: AlertKey, on: boolean) {
    this.controls.setAlert(key, on);
  }
  setVideo(patch: Partial<RemoteData['video']>) {
    this.controls.setVideo(patch);
  }
  setDrawingAutoplay(on: boolean) {
    this.controls.setDrawingAutoplay(on);
  }

  // 대기 중인 후원
  acceptPending(id: string) {
    this.pending.accept(id);
  }
  rejectPending(id: string) {
    this.pending.reject(id);
  }
  resolveQuest(id: string, success: boolean) {
    this.pending.resolveQuest(id, success);
  }
  pickLuckyBox(id: string, box: number) {
    this.pending.pickLuckyBox(id, box);
  }
  startPlay(id: string) {
    this.pending.startPlay(id);
  }
  submitPlay(id: string, answer: string) {
    this.pending.submitPlay(id, answer);
  }
  giveUpPlay(id: string) {
    this.pending.giveUpPlay(id);
  }
  drawingStrokes(id: string): Promise<DrawingPoint[] | null> {
    return this.pending.drawingStrokes(id);
  }

  // 투표
  startVote(form: VoteForm) {
    this.vote.start(form);
  }
  pauseVote() {
    this.vote.pause();
  }
  resumeVote() {
    this.vote.resume();
  }
  endVote() {
    this.vote.end();
  }
  setVoteTime(totalSeconds: number) {
    this.vote.setTime(totalSeconds);
  }

  // 크루 후원
  startCrew() {
    this.crew.start();
  }
  endCrew() {
    this.crew.end();
  }
  adjustCrew(memberId: string, field: 'score' | 'contribution', delta: number) {
    this.crew.adjust(memberId, field, delta);
  }
  refreshCrew() {
    void this.crew.sync();
  }

  // 투네애드
  playAd(id: string) {
    this.ads.play(id);
  }
  skipAd(id: string) {
    this.ads.skip(id);
  }
  setAdAutoPlay(on: boolean) {
    this.ads.setAutoPlay(on);
  }
}

function emptyCrew(): CrewState {
  return { members: [], event: { on: false, score: 1, contribution: 1 }, goal: { on: false, score: 0 }, totalCash: 0, logs: [] };
}
