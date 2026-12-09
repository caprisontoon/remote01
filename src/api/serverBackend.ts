// 투네이션 서버(개발 서버) 연동 백엔드.
// 1단계: 로그인, 후원 리스트(알림 목록 + 실시간), 퀵 제어, 다시 재생, 차단, 볼륨, 후원 사용, 알림 설정, 영상 설정,
//        다른 기기·크리에이터 페이지에서 바뀐 설정 받기.
// 2단계: 대기 중인 후원(퀘스트·럭키박스·플레이·영상 수락), 투표, 크루 후원, 뽑기(기록·완료·검색·잔여), 투네애드.
// 공지·알림(종) 목록은 기존 앱과 같이 /service/notice로 받는다.
import { AD_TERMS_HIDDEN_KEY, MockBackend, adTermsMessage } from './mock';
import type { DesktopBridge } from '../platform';
import type { RemoteData } from '../state/data';
import type { Store } from '../state/store';
import type { AlertKey, CrewState, Donation, PendingItem, QuickKind, UsageKey, VolumeKey, VoteForm } from '../types';
import type { DrawSearchQuery, DrawSearchResult } from './backend';
import {
  AD_ERROR,
  DRAW_CATEGORY,
  adFrom,
  adsFrom,
  chzzkEmojisFrom,
  gameFromSocket,
  gamesFrom,
  crewConfBody,
  crewEndResult,
  crewFromManage,
  crewLogsFrom,
  crewResult,
  crewStartBody,
  drawFromList,
  luckyResult,
  luckyToPending,
  playAnswer,
  playResultOf,
  playToPending,
  questResult,
  questToPending,
  voteCreateBody,
  voteFromStatus,
  votePresetsFrom,
  voteTableFrom,
  withVoteChoice,
  type VoteTable,
} from './serverWidgets';
import { boardFrom, confFromPacket, savedItemsFrom, type WallpaperBoard, type WallpaperItem, type WallpaperSave } from '../lib/wallpaper';
import { closeWallpaperWindow } from '../platform';
import { START_BLOCK_MESSAGE, isCrewLive, startBlockers, validateManual } from '../lib/crew';
import { decompressFromBase64 } from 'lz-string';
import type { DrawingPoint } from '../types';
import { LIST_LIMIT, tabOf } from '../lib/donation';
import {
  ALERT_FIELD,
  PAUSE_TYPE,
  REMOTE_CANCEL,
  SKIP_PATH,
  USAGE_FIELDS,
  VOLUME_FIELD,
  alertListToDonations,
  decodeReplayData,
  configToState,
  isProductionHost,
  bannersFrom,
  noticesFrom,
  matchByArrival,
  matchFromQueue,
  playingDonationId,
  type AlertboxPlayingInfo,
  remotePacketToState,
  socketToDonation,
  type ServerCall,
  type ServerCommand,
  type ServerEvent,
  type ServerInfo,
} from './toonaServer';

type Server = DesktopBridge['server'];

/** 내가 바꾼 값의 메아리(서버가 모든 기기에 다시 보내는 같은 변경)를 무시하는 시간 */
const ECHO_MS = 1500;
const VOLUME_DEBOUNCE_MS = 400;

export class ServerBackend extends MockBackend {
  private info: ServerInfo | null = null;
  private received = 0;
  private localAt = new Map<string, number>();
  private volumeTimers = new Map<VolumeKey, ReturnType<typeof setTimeout>>();
  private offEvent?: () => void;
  private voteTable: VoteTable = {};
  private voteSync?: ReturnType<typeof setTimeout>;
  /** 뽑기 당첨 기록 (뽑기 탭). 알림 목록의 뽑기 행 대신 쓴다 */
  private drawRecords: Donation[] = [];
  /** 게임 후원 (게임 탭). 게임 후원 전용 목록을 쓴다 */
  private gameRecords: Donation[] = [];
  /** 수락 대기 영상: 대기 카드 id → 수락·거절에 필요한 값 */
  private videoRefs = new Map<string, { forward: string; time: string; donation: Donation }>();
  /** 수락 대기 그림: 대기 카드 id → 수락·거절에 필요한 값 (p = replay_data 원본, 획 데이터 주소) */
  private drawingRefs = new Map<string, { replayRaw: string; time: string; info: string; donation: Donation }>();
  /** 크루: 방송 정보 원본(시작 요청에 그대로 쓴다)·설정 원본 */
  private crewStream: Record<string, unknown> | null = null;
  private crewConf: Record<string, unknown> | null = null;
  private crewLive = false;
  private crewTimer?: ReturnType<typeof setInterval>;
  private chatOpen = new Set<string>();
  private chatErrorShown = new Set<string>();
  /** 로그인 세션 번호. 로그아웃하면 올려, 그 전에 시작한 요청이 끝나도 상태·타이머를 되살리지 않게 한다 */
  private session = 0;
  /** 수락·거절 요청 중인 영상·그림 카드 id → 그 사이 다른 기기(또는 서버 메아리)에서 처리됐는지 */
  private deciding = new Map<string, boolean>();
  /** 웹소켓·이 기기 조작으로 리스트·대기 카드가 바뀐 순번 (HTTP 목록이 그보다 늦게 도착해도 덮어쓰지 않게) */
  private seq = 0;
  private touchedSeq = new Map<string, number>();
  /** 로그인 뒤 뽑기 기록을 한 번 받았는지 (처음 받은 기록은 새 뽑기로 세지 않는다) */
  private drawLoaded = false;

  constructor(store: Store<RemoteData>, private srv: Server) {
    super(store);
  }

  // ------------------------------------------------------------------ 세션

  boot() {
    this.offEvent?.();
    this.offEvent = this.srv.onEvent((ev) => this.onEvent(ev));
    const session = this.session;
    void (async () => {
      const info = await this.srv.info();
      if (session !== this.session) return;
      this.info = info;
      if (this.info.loggedIn) await this.enterServer();
      else this.setPhase('login');
    })();
  }

  async serverLogin(kind: 'web' | 'controller', value?: string) {
    const r = kind === 'web' ? await this.srv.loginWeb() : await this.srv.loginController(value ?? '');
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
    void this.srv.logout();
    this.leave();
  }

  /** 연결 계정의 트위치·치지직 채널 채팅을 받는다 (유튜브는 아직 지원하지 않는다) */
  private startLiveChat() {
    const ch = this.info?.channels ?? {};
    this.chatOpen.clear();
    this.chatErrorShown.clear();
    if (!ch.twitch && !ch.chzzk) {
      if (ch.youtube) this.toast('유튜브 채팅은 아직 연결하지 않습니다. 트위치·치지직 채널이 연결되어 있으면 채팅이 보입니다.', 'info', 5000);
      return;
    }
    void this.srv.chatStart({ twitch: ch.twitch, chzzk: ch.chzzk });
  }

  private leave(message?: string) {
    // 진행 중인 enterServer·reload·목록 요청이 끝나도 알림창·공지 타이머·채팅을 다시 켜지 않게 한다
    this.session++;
    void this.srv.chatStop();
    void this.srv.alertboxStop?.();
    this.alertboxPlaying = null;
    this.liveQueue = [];
    this.liveArrivals = [];
    closeWallpaperWindow();
    clearInterval(this.noticeTimer);
    this.stop();
    clearInterval(this.crewTimer);
    clearTimeout(this.voteSync);
    this.volumeTimers.forEach(clearTimeout);
    this.volumeTimers.clear();
    // 다음 로그인(다른 계정일 수 있다)으로 넘어가지 않게 비운다
    this.info = null;
    this.received = 0;
    this.localAt.clear();
    this.crewLive = false;
    this.crewStream = null;
    this.crewConf = null;
    this.crewOps++;
    this.deciding.clear();
    this.touchedSeq.clear();
    this.drawLoaded = false;
    this.set((s) => ({ session: { ...s.session, phase: 'login', user: undefined, showAd: false }, live: { state: 'off' }, donations: [], playingIds: [] }));
    if (message) this.toast(message, 'error', 4000);
  }

  private async enterServer() {
    const session = this.session;
    // 연결된 방송 채널(채팅용)을 받아 둔다
    await this.srv.refreshChannels().catch(() => undefined);
    const info = await this.srv.info();
    if (session !== this.session) return;
    this.info = info;
    const host = new URL(this.info.host).host;
    const how = this.info.method === 'apikey' ? 'API 키' : this.info.method === 'controller' ? '웹 리모컨 주소' : '웹 로그인';
    const prod = isProductionHost(this.info.host);
    this.set((s) => ({
      session: { ...s.session, phase: 'ready', user: { nickname: this.info?.linktag || '투네이션 계정', loginMethod: `${host} · ${how}` }, showAd: false },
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
    this.drawRecords = [];
    this.gameRecords = [];
    this.videoRefs.clear();
    this.drawingRefs.clear();
    this.deciding.clear();
    this.touchedSeq.clear();
    this.drawLoaded = false;
    this.playQueue = [];
    this.start();
    await this.reload();
    if (session !== this.session) return;
    // 보이지 않는 알림창·시작 팝업은 로그인마다 한 번만 (다시 받기마다 열면 알림창이 처음부터 다시 받아 받은 시각이 어긋나고 팝업이 또 뜬다).
    // 알림창 주소를 바꾸면 설정 화면이 직접 다시 연다
    this.startAlertbox();
    void this.loadStartupPopups();
    void this.srv.connect();
    this.startLiveChat();
  }

  async serverReload() {
    const session = this.session;
    await this.reload();
    // 받는 사이 로그아웃했으면 알리지 않는다
    if (session === this.session) this.toast('서버에서 다시 받았습니다.');
  }

  /** 알림 목록·리모컨 설정·차단 목록을 다시 받는다 */
  async reload() {
    const session = this.session;
    const since = this.seq;
    const [list, conf, blocks] = await Promise.allSettled([this.srv.fetch('alertList'), this.srv.fetch('remoteConfig'), this.srv.fetch('blockList')]);
    if (session !== this.session) return;
    if (list.status === 'fulfilled') {
      this.voteTable = { ...this.voteTable, ...voteTableFrom(list.value.body) };
      const items = alertListToDonations(list.value.body)
        .filter((d) => d.kind !== 'draw' && d.kind !== 'game')
        .map((d) => this.withVote(d));
      // 요청하는 동안 웹소켓으로 받은 후원은 목록 응답에 아직 없을 수 있어 남긴다
      const ids = new Set(items.map((d) => d.id));
      const newer = this.d.donations.filter((d) => d.kind !== 'draw' && d.kind !== 'game' && !ids.has(d.id) && this.touchedAfter(d.id, since));
      this.set({ donations: keepPerTab([...items, ...newer, ...this.drawRecords, ...this.gameRecords]) });
      if (list.value.status !== 200 || (!items.length && !Array.isArray((list.value.body as { list?: unknown })?.list))) {
        this.toast(`알림 목록 응답을 읽지 못했습니다 (HTTP ${list.value.status}). 설정 > 투네이션 연동에서 연동 기록을 저장해 전달해 주세요.`, 'error', 5000);
      }
    } else this.toast(`알림 목록을 받지 못했습니다: ${errText(list.reason)}`, 'error', 5000);
    if (conf.status === 'fulfilled') {
      this.set((s) => configToState(conf.value.body, s));
      const data = (conf.value.body as { data?: Record<string, unknown> } | null)?.data;
      if (data && 'advertise_autoplay' in data) this.set({ adAutoPlay: !!data.advertise_autoplay });
      if (data && 'painting_autoplay' in data) this.set({ drawingAutoplay: !!data.painting_autoplay });
    }
    else this.toast(`리모컨 설정을 받지 못했습니다: ${errText(conf.reason)}`, 'error', 5000);
    void this.loadNotices();
    void this.loadVote();
    void this.loadPending();
    void this.loadDraw();
    void this.loadAds();
    void this.loadCrew();
    void this.loadGames();
    void this.loadEmojis();
    if (blocks.status === 'fulfilled') {
      const raw = (blocks.value.body as { list?: unknown })?.list ?? blocks.value.body;
      if (Array.isArray(raw)) {
        const ids = raw.map((b) => (b && typeof b === 'object' ? (b as { acc?: unknown }).acc : b)).filter((x): x is string => typeof x === 'string' && !!x);
        this.set({ blockedDonors: ids.map((a) => `acc:${a}`) });
      }
    }
  }

  /** 서버 모드에서는 가상 후원·대기 후원·채팅을 만들지 않는다. 투표 등 남은 목업 타이머만 돌린다 */
  protected start() {
    if (this.timers.length) return;
    this.timers.push(setInterval(() => this.tick(), 1000));
  }

  /** 퀘스트·럭키박스·플레이의 마감은 서버가 처리하고 결과를 웹소켓으로 보낸다. 여기서 지우거나 가짜 실패 행을 만들지 않는다 */
  protected override expirePending(_now: number) {}

  /** 리스트에 넣은 순번을 기록한다 (HTTP 목록과 합칠 때 더 새로운 것을 남긴다) */
  protected override addToList(items: Donation[], queue: boolean) {
    for (const d of items) this.touch(d.id);
    super.addToList(items, queue);
  }

  private touch(id: string) {
    this.touchedSeq.delete(id);
    this.touchedSeq.set(id, ++this.seq);
    // 오래된 기록부터 버린다 (Map은 넣은 순서를 지킨다)
    if (this.touchedSeq.size > 5000) this.touchedSeq.delete(this.touchedSeq.keys().next().value!);
  }
  private touchedAfter(id: string, since: number) {
    return (this.touchedSeq.get(id) ?? 0) > since;
  }

  // ------------------------------------------------------------------ 실시간

  private onEvent(ev: ServerEvent) {
    if (ev.type === 'forceLogout') return this.leave(ev.message);
    if (ev.type === 'alertboxPlaying') {
      this.alertboxPlaying = ev.playing;
      this.set({ playingIds: [] });
      this.syncPlaying();
      // 진단: 알림창이 무엇을 재생하는지와 리스트에서 찾은 후원 (재생 중인 후원 강조가 안 될 때 원인 확인)
      const p = ev.playing;
      if (p) {
        const id = this.d.playingIds[0];
        void this.srv.note?.(`알림창 재생: ${p.codeName || '-'} code_ex=${p.codeEx} time=${p.time || '-'} 받은 시각=${p.arrivedAt ? new Date(p.arrivedAt).toISOString().slice(11, 23) : '-'} ${p.name} ${p.amount} → 리스트 ${id ? `일치(${id})` : '일치하는 후원 없음'} [패킷 항목: ${p.keys ?? '-'}]`);
      } else void this.srv.note?.('알림창 재생 끝');
      return;
    }
    if (ev.type === 'alertboxState') return void this.set({ alertbox: ev.state });
    if (ev.type === 'chat') return void this.set((s) => ({ chat: [...s.chat.slice(-299), ev.msg] }));
    if (ev.type === 'chatStatus') {
      const st = ev.status;
      const name = st.platform === 'twitch' ? '트위치' : '치지직';
      if (st.state === 'open' && !this.chatOpen.has(st.platform)) this.toast(`${name} 채팅에 연결되었습니다.`);
      if (st.state === 'open') this.chatOpen.add(st.platform);
      if (st.state === 'error' && st.message && !this.chatErrorShown.has(st.platform)) {
        this.chatErrorShown.add(st.platform);
        this.toast(st.message, 'error', 5000);
      }
      return;
    }
    if (ev.type === 'socket') {
      if (ev.state === 'open') this.set({ live: { state: 'connected', since: Date.now(), received: this.received } });
      else if (ev.state === 'connecting') this.set({ live: { state: 'connecting' } });
      else this.set({ live: { state: 'error', message: ev.message ?? '연결이 끊겼습니다.', retrying: true } });
      return;
    }
    if (ev.type !== 'message') return;
    const msg = ev.data;
    if (!msg || typeof msg !== 'object') return;
    const m = msg as Record<string, unknown>;
    // 다른 기기가 영상·그림을 수락(1)·거절(2)함: payload = 그 후원의 시각
    if ('remote_sync' in m) return m.payload ? this.onRemoteDecision(String(m.payload)) : void this.reload();
    if ('voting' in m) {
      // 실시간 패킷을 먼저 보여 주고, 패킷에 빠진 값이 있을 수 있어 잠시 뒤 서버의 현재 투표로 맞춘다
      this.applyVote(m.data);
      clearTimeout(this.voteSync);
      this.voteSync = setTimeout(() => void this.loadVote(), 800);
      return;
    }
    if (m.eventType === 'CREW_CONF' && m.payload && typeof m.payload === 'object') {
      const p = m.payload as Record<string, unknown>;
      this.crewConf = { ...(this.crewConf ?? {}), ...p };
      if ('isDonation' in p) this.set((s) => ({ usage: { ...s.usage, crew: !!p.isDonation } }));
      return;
    }
    if ('info' in m && m.info && typeof m.info === 'object') return this.onQuest(m.info as Record<string, unknown>);
    const content = (m.content && typeof m.content === 'object' ? m.content : null) as Record<string, unknown> | null;
    if (content?.luckybox && typeof content.luckybox === 'object') return this.onLucky(content.luckybox as Record<string, unknown>);
    if (content?.playbox && typeof content.playbox === 'object') return this.onPlay(Number(m.code), m);
    if (content?.game && typeof content.game === 'object') {
      const g = gameFromSocket(content);
      if (g) {
        this.gameRecords = [g, ...this.gameRecords.filter((x) => x.id !== g.id)].slice(0, LIST_LIMIT);
        this.addToList([g], false);
      }
      return;
    }
    const code0 = Number(m.code);
    if (code0 === 403) return void this.loadDraw();
    // 크리에이터 페이지에서 벽지 디자인을 바꿈 → 벽지 창에 반영 (기존 앱과 같이 conf만)
    if (code0 === 480) {
      const conf = confFromPacket(m);
      if (conf) this.set((s) => ({ wallpaperConf: { seq: (s.wallpaperConf?.seq ?? 0) + 1, conf } }));
      return;
    }
    if (code0 === 475 && content?.toonad) return this.onAd(content.toonad as Record<string, unknown>, false);
    if (code0 === 463 && content?.toonad) return this.onAd(content.toonad as Record<string, unknown>, true);
    if (code0 === 474 && content?.hash) return void this.set((s) => ({ ads: s.ads.filter((a) => a.id !== String(content.hash)) }));
    if ('remote' in m) {
      const code = Number(m.code);
      if (code === REMOTE_CANCEL) return;
      if (code === 473) return void this.set({ adAutoPlay: !!m.value });
      if (code === 248) return void (this.isEcho({ drawingAutoplay: true }) || this.set({ drawingAutoplay: !!m.value }));
      const patch = remotePacketToState(code, m.value, this.d);
      if (patch && !this.isEcho(patch)) this.set(patch);
      return;
    }
    if (Number(m.code_ex) === 701) return void this.loadDraw();
    const d0 = socketToDonation(m);
    if (d0) {
      // 크루 후원: [멤버] 메시지, UP 유형은 리스트에 넣지 않는다. 점수는 웹소켓으로 오지 않아 방송 정보를 다시 받는다
      if (Number(m.code_ex) === 1600) {
        const crew = (content?.crew ?? {}) as Record<string, unknown>;
        // 크루 후원이 오면 점수가 바뀌었고, 다른 곳에서 시작한 방송일 수도 있다
        void this.syncCrew();
        if (crew.crew_donation_type === 'UP') return;
        if (crew.memberName) d0.text = `[${String(crew.memberName)}] ${d0.text ?? ''}`.trim();
      }
      // 수락 대기 영상: 리스트가 아니라 대기 중인 후원으로
      if (m.intercept === 1 && d0.kind === 'video') return this.addPendingVideo(d0, m);
      // 그림 자동 재생이 꺼져 있으면 그림 후원은 수락 대기
      if (d0.kind === 'drawing' && !this.d.drawingAutoplay) return this.addPendingDrawing(d0, m);
      const d = this.withVote(d0);
      this.received++;
      this.addToList([d], false);
      // 재생 중인 후원 표시: 알림창이 열린 뒤 받은 후원을 받은 순서대로 줄 세운다 (알림창도 이 순서로 재생)
      if (this.d.alertbox.state !== 'off') {
        this.liveQueue = [...this.liveQueue, d.id].slice(-3000);
        this.liveArrivals = [...this.liveArrivals, { id: d.id, at: Date.now() }].slice(-3000);
        // 알림창이 이 후원을 리모컨보다 먼저 재생하기 시작했을 수 있다
        if (this.alertboxPlaying && !this.d.playingIds.length) this.syncPlaying();
      }
      const live = this.d.live;
      if (live.state === 'connected') this.set({ live: { ...live, received: this.received } });
    }
  }

  /** 방금 이 기기에서 바꾼 값이면 서버가 되돌려 보낸 같은 변경이므로 무시한다 */
  private isEcho(patch: Partial<RemoteData>) {
    const now = Date.now();
    const keys = Object.keys(patch);
    return keys.length > 0 && keys.every((k) => now - (this.localAt.get(k) ?? 0) < ECHO_MS);
  }
  private touched(...keys: (keyof RemoteData)[]) {
    const now = Date.now();
    keys.forEach((k) => this.localAt.set(k, now));
  }

  private async send(c: ServerCommand, revert?: () => void) {
    try {
      const r = await this.srv.command(c);
      if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
      const body = r.body as { error?: unknown; code?: unknown } | null;
      if (body && typeof body === 'object' && 'error' in body && body.error) throw new Error(String(body.error));
    } catch (e) {
      revert?.();
      this.toast(`서버에 반영하지 못했습니다: ${errText(e)}`, 'error', 4000);
    }
  }

  // ------------------------------------------------------------------ 후원 리스트

  replay(id: string) {
    // 게임 후원: replay/{idx_game}/3
    if (id.startsWith('g:')) {
      void this.call({ method: 'POST', path: '/streamer/submit/alert/replay/{game}/3', vars: { game: id.slice(2) }, form: {} }).catch((e) => this.fail('다시 재생하지 못했습니다', e));
      return this.toast('게임 후원 다시 재생을 요청했습니다.');
    }
    if (id.startsWith('rv2:')) {
      void this.call({ method: 'POST', path: '/dapi/streamer/submit/roulette_v2/replay/{hash}', form: { idx_log: id.slice(4) } }).catch((e) => this.fail('다시 재생하지 못했습니다', e));
      return this.toast('뽑기 다시 재생을 요청했습니다.');
    }
    const d = this.d.donations.find((x) => x.id === id);
    if (!d?.server) return this.toast('다시 재생할 수 없는 후원입니다.', 'error');
    if (!d.server.replay) return this.toast('이 알림은 다시 재생할 수 없습니다.', 'error');
    void this.send({ name: 'replay', time: d.server.time, replayType: d.server.replay });
    this.toast(`다시 재생을 요청했습니다: ${d.nickname}`);
  }

  block(donorId: string) {
    const acc = accOf(donorId);
    if (!acc) return this.toast('계정 정보가 없어 차단할 수 없습니다.', 'error');
    this.set((s) => ({ blockedDonors: s.blockedDonors.includes(donorId) ? s.blockedDonors : [...s.blockedDonors, donorId] }));
    void this.send({ name: 'block', acc, on: true }, () => this.set((s) => ({ blockedDonors: s.blockedDonors.filter((x) => x !== donorId) })));
  }

  unblock(donorId: string) {
    const acc = accOf(donorId);
    this.set((s) => ({ blockedDonors: s.blockedDonors.filter((x) => x !== donorId) }));
    if (acc) void this.send({ name: 'block', acc, on: false });
  }

  // ------------------------------------------------------------------ 퀵 제어

  togglePause(kind: QuickKind) {
    const on = !this.d.paused[kind];
    this.touched('paused');
    this.set((s) => ({ paused: { ...s.paused, [kind]: on } }));
    void this.send({ name: 'pause', type: PAUSE_TYPE[kind], on }, () => this.set((s) => ({ paused: { ...s.paused, [kind]: !on } })));
  }

  skip(kind: QuickKind) {
    void this.send({ name: 'skip', path: SKIP_PATH[kind] });
    this.toast('건너뛰기를 보냈습니다.');
  }

  // ------------------------------------------------------------------ 제어 위젯

  setVolume(key: VolumeKey, value: number) {
    const v = Math.max(0, Math.min(100, Math.round(value)));
    this.touched('volume');
    this.set((s) => ({ volume: { ...s.volume, [key]: v } }));
    clearTimeout(this.volumeTimers.get(key));
    this.volumeTimers.set(
      key,
      setTimeout(() => {
        this.touched('volume');
        void this.send({ name: 'volume', type: `${VOLUME_FIELD[key]}_volume`, value: v });
      }, VOLUME_DEBOUNCE_MS),
    );
  }

  setUsageMaster(on: boolean) {
    this.touched('usageMaster');
    this.set({ usageMaster: on });
    void this.send({ name: 'switch', type: 'disabled_donation', on: !on }, () => this.set({ usageMaster: !on }));
  }

  setUsage(key: UsageKey, on: boolean) {
    // 크루 후원은 크루 설정 API로 바꾼다 (기존 앱과 같다)
    if (key === 'crew') return void this.switchCrew(on);
    this.touched('usage');
    this.set((s) => ({ usage: { ...s.usage, [key]: on } }));
    for (const type of USAGE_FIELDS[key]) void this.send({ name: 'switch', type, on }, () => this.set((s) => ({ usage: { ...s.usage, [key]: !on } })));
  }

  setAlert(key: AlertKey, on: boolean) {
    this.touched('alerts');
    this.set((s) => ({ alerts: { ...s.alerts, [key]: on } }));
    void this.send({ name: 'switch', type: ALERT_FIELD[key], on }, () => this.set((s) => ({ alerts: { ...s.alerts, [key]: !on } })));
  }

  setVideo(patch: Partial<RemoteData['video']>) {
    this.touched('video');
    const before = this.d.video;
    this.set((s) => ({ video: { ...s.video, ...patch } }));
    const revert = () => this.set({ video: before });
    if (patch.autoplay !== undefined) void this.send({ name: 'switch', type: 'video_autoplay', on: patch.autoplay }, revert);
    if (patch.audioOnly !== undefined) void this.send({ name: 'switch', type: 'video_hide', on: patch.audioOnly }, revert);
  }

  // ------------------------------------------------------------------ 범용 요청

  /** 2단계 위젯 요청. HTTP 오류면 예외 */
  private async call(c: ServerCall): Promise<unknown> {
    const r = await this.srv.call(c);
    if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
    return r.body;
  }
  private fail(what: string, e: unknown) {
    this.toast(`${what}: ${errText(e)}`, 'error', 4000);
  }

  // ------------------------------------------------------------------ 재생 중인 후원 (통합 알림창 싱크, p46)

  private alertboxPlaying: AlertboxPlayingInfo | null = null;
  /** 알림창을 연 뒤 실시간으로 받은 후원 (받은 순서, 알림창이 아직 재생하지 않은 것) */
  private liveQueue: string[] = [];
  /** 같은 후원들을 받은 시각 (알림창이 받은 시각과 맞춘다) */
  private liveArrivals: { id: string; at: number }[] = [];

  /** 저장된 통합 알림창 주소로 보이지 않는 알림창을 연다 (설정 > 투네이션 연동) */
  private startAlertbox() {
    let url = '';
    try {
      url = String(JSON.parse(localStorage.getItem('toona.settings') ?? '{}').serverAlertbox ?? '');
    } catch {
      /* 설정이 없으면 열지 않는다 */
    }
    if (url) void this.srv.alertboxStart?.(url);
    else this.set({ alertbox: { state: 'off' } });
  }

  /** 알림창이 지금 재생 중인 알림 → 후원 리스트 강조 (기존 목업 타이머 대신 실제 알림창을 따른다) */
  private syncPlaying() {
    const p = this.alertboxPlaying;
    let id: string | null = null;
    if (p) {
      // 패킷에 시각이 있으면 시각으로, 없으면(실제 알림창) 받은 순서로 맞춘다
      id = playingDonationId(p, this.d.donations) ?? matchByArrival(this.liveArrivals, this.d.donations, p);
      if (id) {
        // 받은 순서 줄도 맞춰 둔다 (받은 시각이 없는 알림이 올 때 쓰는 예비 방법)
        const i = this.liveQueue.indexOf(id);
        if (i >= 0) this.liveQueue = this.liveQueue.slice(i + 1);
      } else {
        const r = matchFromQueue(this.liveQueue, this.d.donations, p);
        id = r.id;
        this.liveQueue = r.queue;
      }
    }
    // 목업의 재생 타이머가 지우지 않도록 끝 시각을 두지 않는다 (알림창이 끝났다고 알려 줄 때 지운다)
    this.playingUntil = Number.MAX_SAFE_INTEGER;
    const next = id ? [id] : [];
    if (next.join() !== this.d.playingIds.join()) this.set({ playingIds: next });
  }

  // ------------------------------------------------------------------ 시작 팝업 (기존 앱과 같은 요청)

  /** 언어 설정 (기존 앱: 배너 영역 이름, 기프트 도착 팝업은 한국어일 때만) */
  private lang(): string {
    try {
      return String(JSON.parse(localStorage.getItem('toona.settings') ?? '{}').language ?? 'ko');
    } catch {
      return 'ko';
    }
  }

  /** 광고 팝업(관리자 배너) · 투네애드 약관 동의 · 기프트 도착 — 로그인 직후 한 번 */
  private async loadStartupPopups() {
    await Promise.allSettled([this.loadBanners(this.session), this.loadAdTerms(this.session), this.loadDelivery(this.session)]);
  }

  /** GET /dapi/service/banner/get/list → {code:200, data:{그룹:[{image_path, banner_link}]}} (p34 광고 팝업) */
  private async loadBanners(session: number) {
    if (Number(localStorage.getItem('toona.adHiddenUntil') ?? 0) > Date.now()) return;
    const area = this.lang() === 'ko' ? 'streamer_controller' : 'streamer_controller_eng';
    const r = await this.srv.call({ method: 'GET', path: '/dapi/service/banner/get/list?area_name={area}', vars: { area } });
    if (session !== this.session) return;
    const banners = bannersFrom(r.body);
    if (banners.length) this.set((s) => ({ banners, session: { ...s.session, showAd: true } }));
  }

  /** GET /service/advertise/terms/popup/{hash} → {popup:true}이면 투네애드 약관 동의 팝업 ('오늘 하루 열지 않음'이면 건너뜀) */
  private async loadAdTerms(session: number) {
    if (Number(localStorage.getItem(AD_TERMS_HIDDEN_KEY) ?? 0) > Date.now()) return;
    const r = await this.srv.call({ method: 'GET', path: '/service/advertise/terms/popup/{hash}' });
    if (session !== this.session) return;
    if ((r.body as { popup?: unknown } | null)?.popup === true) this.set((s) => ({ startup: { ...s.startup, adTerms: true } }));
  }

  /** 기프트 도착 팝업: 미사용 아이템 > 0, 한국어, 서버의 보지 않기 기간이 아닐 때 (popup_type 5) */
  private async loadDelivery(session: number) {
    if (this.lang() !== 'ko') return;
    const num = async (path: string) => {
      const r = await this.srv.call({ method: 'GET', path });
      return typeof r.body === 'number' ? r.body : null;
    };
    const ready = await num('/streamer/inventory/delivery/ready/{hash}');
    if (!ready || ready <= 0) return;
    const [expire, review, block] = await Promise.all([
      num('/streamer/expire_warn/{hash}'),
      num('/streamer/inventory/review/writeable/{hash}'),
      this.srv.call({ method: 'GET', path: '/streamer/popup/v1/check/block_period/{hash}?popup_type=5' }),
    ]);
    // 기존 앱: 본문 code가 200 또는 401이면 띄운다 (401 = 보지 않기 기록 없음으로 보임)
    const code = Number((block.body as { code?: unknown } | null)?.code);
    if (session !== this.session || (code !== 200 && code !== 401)) return;
    const host = this.info?.host ?? 'https://toon.at';
    this.set((s) => ({ startup: { ...s.startup, delivery: { ready, expire: expire ?? 0, review: review ?? 0, inventoryUrl: `${host}/streamer/inventory` } } }));
  }

  async answerAdTerms(agree: boolean) {
    const r = (await this.srv.toonaAdAgree?.(agree)) ?? { ok: false, error: '지원하지 않는 버전' };
    if (!r.ok) {
      void this.srv.note?.(`투네애드 약관 ${agree ? '동의' : '거절'} 실패: ${r.error ?? ''}`);
      return { ok: false, message: '투네애드 서비스 약관 동의에 실패하였습니다. 다시 시도해주세요.' };
    }
    // 기존 앱: 닫힌 뒤 알림 설정도 바꾼다 (결과는 기록만)
    void this.srv.call({ method: 'GET', path: '/service/toonaad/alert/change/{hash}/{agree}', vars: { agree: agree ? '1' : '0' } }).catch(() => undefined);
    this.set((s) => ({ startup: { ...s.startup, adTerms: false } }));
    return { ok: true, message: adTermsMessage(agree) };
  }

  closeDelivery(blockDays: 0 | 1 | 7) {
    if (blockDays) {
      const path = '/streamer/popup/v1/set/popup_block/{hash}?popup_type=5&block_days={days}';
      void this.srv.call({ method: 'GET', path, vars: { days: String(blockDays) } }).catch(() => undefined);
    }
    super.closeDelivery(blockDays);
  }

  // ------------------------------------------------------------------ 공지 · 알림(종)

  /** 읽은 공지 (이 PC에 저장해 다시 켜도 유지) */
  private readNotices = loadReadNotices();
  private noticeTimer?: ReturnType<typeof setInterval>;

  /** 기존 앱과 같이 GET /service/notice. 첫 공지 = 상단 공지, 전체 = 알림 목록. 10분마다 다시 받는다 */
  private async loadNotices() {
    clearInterval(this.noticeTimer);
    this.noticeTimer = setInterval(() => void this.loadNotices(), 10 * 60_000);
    const session = this.session;
    try {
      const r = await this.srv.fetch('notice');
      if (session !== this.session || r.status >= 400) return;
      const list = noticesFrom(r.body, this.info?.host ?? 'https://toon.at');
      if (!list.length) return;
      const top = list[0];
      this.set({
        notice: { text: top.title, url: top.url || undefined },
        alarms: list.map((n) => ({ id: n.id, title: n.title, url: n.url, createdAt: n.createdAt, read: this.readNotices.has(n.id) })),
      });
    } catch {
      /* 공지가 없어도 리모컨은 쓴다 (연결 안내를 그대로 둔다) */
    }
  }

  readAlarm(id: string) {
    this.readNotices.add(id);
    saveReadNotices(this.readNotices);
    super.readAlarm(id);
  }
  readAllAlarms() {
    for (const a of this.d.alarms) this.readNotices.add(a.id);
    saveReadNotices(this.readNotices);
    super.readAllAlarms();
  }

  // ------------------------------------------------------------------ 벽지 (기존 앱 벽지 관리창과 같은 요청)

  /** 벽지 등록: 그 후원의 이미지 관련 원본 값을 연동 기록에 남긴다 (후원별 이미지가 안 나올 때 원인 확인) */
  registerWallpaper(id: string) {
    const d = this.d.donations.find((x) => x.id === id);
    if (d) {
      const w = d.server?.wall;
      let fields: unknown = null;
      try {
        fields = w?.fields ? JSON.parse(w.fields) : null;
      } catch {
        fields = w?.fields;
      }
      void this.srv.note?.(`벽지 등록: 알림 ${d.server?.code ?? d.kind}, extra_image=${w?.extraImage ?? '-'}, 시그니처 이미지=${w?.signatureImage ?? '-'}`, fields);
    }
    super.registerWallpaper(id);
  }

  async loadWallpaper(): Promise<WallpaperBoard | { error: string }> {
    try {
      const r = await this.srv.call({ method: 'GET', path: '/dapi/streamer/get/wallpapers/{hash}' });
      const board = r.status < 400 ? boardFrom(r.body, this.info?.host ?? 'https://toon.at') : null;
      if (!board) return { error: `벽지 정보를 받지 못했습니다. (${r.status < 400 ? serverText(r.body) : `HTTP ${r.status}`})` };
      return board;
    } catch (e) {
      return { error: `벽지 정보를 받지 못했습니다. (${errText(e)})` };
    }
  }

  async saveWallpaper(p: WallpaperSave): Promise<WallpaperItem[] | null> {
    try {
      const r = await this.srv.call({ method: 'POST', path: '/dapi/streamer/wallpaper/update/{hash}', form: { data: JSON.stringify(p) } });
      return r.status < 400 ? savedItemsFrom(r.body) : null;
    } catch {
      return null;
    }
  }

  async setWallpaperHidden(hidden: boolean) {
    try {
      const r = await this.srv.call({ method: 'POST', path: '/dapi/streamer/wallpaper/update/visible/{hash}', form: { disabled: hidden ? 1 : 0 } });
      // 기존 앱은 응답이 있으면 성공으로 본다
      return r.status < 400 && !!r.body;
    } catch {
      return false;
    }
  }

  // ------------------------------------------------------------------ 투표

  private async loadVote() {
    const session = this.session;
    try {
      const [presets, cur] = await Promise.all([
        this.call({ method: 'GET', path: '/service/voting/preset/{hash}' }),
        this.call({ method: 'GET', path: '/service/voting/current/{hash}' }),
      ]);
      if (session !== this.session) return;
      this.set({ votePresets: votePresetsFrom(presets) });
      this.applyVote(cur);
    } catch (e) {
      if (session === this.session) this.fail('투표 정보를 받지 못했습니다', e);
    }
  }

  private applyVote(cur: unknown) {
    this.set({ vote: voteFromStatus(cur) });
  }

  /** 투표 후원에 투표 제목·고른 항목을 채운다. 모르는 투표면 받아 와서 다시 채운다 */
  private withVote(d: Donation): Donation {
    const v = d.server?.vote;
    if (d.kind !== 'vote' || !v) return d;
    if (!this.voteTable[v.hash]) void this.fetchVoteInfo(v.hash);
    return withVoteChoice(d, v, this.voteTable);
  }
  private fetching = new Set<string>();
  private async fetchVoteInfo(hash: string) {
    if (this.fetching.has(hash)) return;
    this.fetching.add(hash);
    try {
      const r = (await this.call({ method: 'GET', path: '/streamer/fetch/voting/hash/{vote}', vars: { vote: hash } })) as { title_text?: string; items?: unknown[] } | null;
      if (!r?.title_text) return;
      this.voteTable[hash] = { title: r.title_text, items: Array.isArray(r.items) ? r.items.map(String) : [] };
      this.set((s) => ({ donations: s.donations.map((d) => (d.server?.vote?.hash === hash ? withVoteChoice(d, d.server.vote, this.voteTable) : d)) }));
    } catch {
      /* 제목 없이 둔다 */
    } finally {
      this.fetching.delete(hash);
    }
  }

  startVote(form: VoteForm) {
    void (async () => {
      try {
        const r = (await this.call({ method: 'POST', path: '/streamer/submit/voting/create/{hash}', form: voteCreateBody(form) })) as { code?: unknown; message?: unknown } | null;
        if (r && typeof r === 'object' && 'code' in r) {
          return this.toast(`투표를 시작하지 못했습니다. 크리에이터 페이지 > 위젯 > 투표 > 투표위젯 설정에서 '투표 사용하기'가 켜져 있는지 확인해 주세요.${r.message ? ` (${String(r.message)})` : ''}`, 'error', 6000);
        }
        await this.loadVote();
      } catch (e) {
        this.fail('투표를 시작하지 못했습니다', e);
      }
    })();
  }

  private voteAction(path: string, label: string, vars?: Record<string, string | number>, done?: string) {
    void (async () => {
      try {
        await this.call({ method: 'GET', path, vars });
        await this.loadVote();
        if (done) this.toast(done);
      } catch (e) {
        this.fail(`${label}하지 못했습니다`, e);
      }
    })();
  }
  pauseVote() {
    this.voteAction('/streamer/submit/voting/pause/{hash}', '투표를 정지');
  }
  resumeVote() {
    this.voteAction('/streamer/submit/voting/resume/{hash}', '투표를 재개');
  }
  endVote() {
    this.voteAction('/streamer/submit/voting/abort/{hash}', '투표를 종료');
  }
  /** 시간 수정: 새 총 시간(초)을 보낸다 (기존 앱 VotingModify) */
  setVoteTime(totalSeconds: number) {
    this.voteAction('/streamer/submit/voting/changetime/{hash}?duration={dur}', '투표 시간을 수정', { dur: Math.max(1, Math.round(totalSeconds)) }, '투표 시간을 수정했습니다.');
  }

  // ------------------------------------------------------------------ 대기 중인 후원

  private async loadPending() {
    const session = this.session;
    const since = this.seq;
    const [q, l, p] = await Promise.allSettled([
      this.call({ method: 'GET', path: '/streamer/fetch/quest/list/{hash}' }),
      this.call({ method: 'GET', path: '/streamer/fetch/luckybox/list/{hash}' }),
      this.call({ method: 'GET', path: '/streamer/fetch/playbox/list/{hash}' }),
    ]);
    if (session !== this.session) return;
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
    this.set((s) => ({
      pending: [
        ...items.filter((x) => !this.touchedAfter(x.id, since)),
        ...s.pending.filter((x) => keep.has(x.kind) || this.touchedAfter(x.id, since)),
      ],
    }));
    const failed = [q, l, p].filter((r) => r.status === 'rejected').length;
    if (failed) this.toast(`대기 중인 후원 일부를 받지 못했습니다 (${failed}건).`, 'error', 4000);
  }

  private upsertPending(item: PendingItem) {
    this.touch(item.id);
    this.set((s) => ({ pending: s.pending.some((x) => x.id === item.id) ? s.pending.map((x) => (x.id === item.id ? item : x)) : [...s.pending, item] }));
  }
  private dropPending(id: string) {
    this.touch(id);
    this.set((s) => ({ pending: s.pending.filter((x) => x.id !== id) }));
  }

  private onQuest(info: Record<string, unknown>) {
    const id = `q:${String(info.quest_id ?? '')}`;
    const p = questToPending(info);
    if (p) return this.upsertPending(p);
    this.dropPending(id);
    const r = questResult(info);
    if (r) this.addToList([r], false);
  }

  private onLucky(lb: Record<string, unknown>) {
    const p = luckyToPending(lb);
    if (p) return this.upsertPending(p);
    this.dropPending(`lb:${String(lb.luckybox_id ?? '')}`);
    const r = luckyResult(lb);
    if (r) this.addToList([r], false);
  }

  private onPlay(code: number, msg: Record<string, unknown>) {
    const pb = (msg.content as { playbox: Record<string, unknown> }).playbox;
    const id = `pb:${String(pb.playbox_id ?? '')}`;
    if (code === 251 || code === 252) {
      const p = playToPending(code === 252 ? { ...msg, content: { ...(msg.content as object), playbox: { ...pb, state: 2 } } } : msg);
      if (p) this.upsertPending(p);
      return;
    }
    const old = this.d.pending.find((x) => x.id === id);
    if (code === 256 || code === 254 || code === 255 || code === 257 || code === 258) this.dropPending(id);
    const result = playResultOf(code);
    if (result) {
      const base = old ?? playToPending(msg);
      if (base) this.addToList([{ id: `pr:${pb.playbox_id}`, kind: 'play', donorId: base.donorId, nickname: base.nickname, account: base.account, cash: base.cash, createdAt: Date.now(), title: base.kind === 'play' ? { choice: '객관식', initial: '초성', drawing: '그림' }[base.mode] : '', result }], false);
    }
  }

  private addPendingVideo(d: Donation, msg: Record<string, unknown>) {
    const time = d.server?.time ?? '';
    const id = `v:${time}`;
    this.videoRefs.set(id, { forward: String(msg.forward_data ?? ''), time, donation: d });
    this.upsertPending({ id, kind: 'video', donorId: d.donorId, nickname: d.nickname, account: d.account, cash: d.cash, createdAt: d.createdAt, title: d.title ?? '', platform: d.platform ?? 'Youtube', thumbnail: d.thumbnail ?? '', url: d.url ?? '', start: d.start, end: d.end, deadline: Infinity });
  }

  private addPendingDrawing(d: Donation, msg: Record<string, unknown>) {
    const time = d.server?.time ?? '';
    const id = `d:${time}`;
    const painting = (decodeReplayData(msg.replay_data)?.painting ?? {}) as { painting_title?: unknown; painting_info?: unknown };
    this.drawingRefs.set(id, { replayRaw: String(msg.replay_data ?? ''), time, info: String(painting.painting_info ?? ''), donation: d });
    this.upsertPending({ id, kind: 'drawing', donorId: d.donorId, nickname: d.nickname, account: d.account, cash: d.cash, createdAt: d.createdAt, title: String(painting.painting_title ?? d.title ?? ''), deadline: Infinity });
  }

  /** 그림 수락: painting/accept, 거절: painting/reject (p = replay_data 원본). 그다음 broadcast(p=time, s=1|2) */
  private async decideDrawing(id: string, allow: boolean) {
    const ref = this.drawingRefs.get(id);
    if (!ref) return this.dropPending(id);
    const label = allow ? '그림을 수락' : '그림을 거절';
    await this.decide(id, ref, this.drawingRefs, label, { method: 'POST', path: allow ? '/streamer/submit/painting/accept/{hash}' : '/streamer/submit/painting/reject/{hash}', form: { p: ref.replayRaw } }, allow);
  }

  /**
   * 영상·그림 수락/거절 공통. 요청 전에 참조를 꺼내 두어, 응답보다 먼저 온 remote_sync(서버 메아리)가 같은 행을 또 넣지 않게 한다.
   * 첫 요청이 실패하면 카드를 되살린다 (영상·그림은 목록 API가 없어 지우면 다시 받을 수 없다)
   */
  private async decide<R extends { time: string; donation: Donation }>(id: string, ref: R, refs: Map<string, R>, label: string, first: ServerCall, allow: boolean) {
    const card = this.d.pending.find((x) => x.id === id);
    const session = this.session;
    refs.delete(id);
    this.deciding.set(id, false);
    this.dropPending(id);
    const ok = await this.pendingCall(label, first);
    const elsewhere = this.deciding.get(id) === true;
    this.deciding.delete(id);
    if (session !== this.session) return;
    if (!ok) {
      // 그 사이 다른 기기에서 처리됐으면 끝난 후원으로 둔다
      if (elsewhere) return this.addToList([ref.donation], false);
      refs.set(id, ref);
      if (card) this.upsertPending(card);
      return;
    }
    this.addToList([ref.donation], false);
    try {
      await this.call({ method: 'POST', path: '/streamer/submit/alert/broadcast/{hash}', form: { p: ref.time, s: allow ? 1 : 2 } });
    } catch (e) {
      // 수락·거절은 서버에 반영됐다. 결과 알림만 실패해 다른 기기·알림창에는 늦게 보이거나 보이지 않을 수 있다
      if (session === this.session) this.fail(`${label}했지만 다른 기기에 결과를 알리지 못했습니다`, e);
    }
  }

  /** 다른 기기에서 영상·그림을 처리했으면 이 기기의 대기 항목도 끝낸다 */
  private onRemoteDecision(time: string) {
    for (const [id, refs] of [[`v:${time}`, this.videoRefs], [`d:${time}`, this.drawingRefs]] as const) {
      // 이 기기가 요청 중이면 그쪽이 행을 넣는다 (여기서도 넣으면 두 줄이 된다)
      if (this.deciding.has(id)) {
        this.deciding.set(id, true);
        continue;
      }
      const ref = refs.get(id);
      if (!ref) continue;
      refs.delete(id);
      this.dropPending(id);
      this.addToList([ref.donation], false);
    }
  }

  async drawingStrokes(id: string): Promise<DrawingPoint[] | null> {
    const ref = this.drawingRefs.get(id);
    if (!ref?.info) return null;
    const text = await this.srv.fetchText(ref.info);
    if (!text) return null;
    try {
      const pts = JSON.parse(decompressFromBase64(text.trim()) || '[]');
      return Array.isArray(pts) ? pts : null;
    } catch {
      return null;
    }
  }

  setDrawingAutoplay(on: boolean) {
    this.touched('drawingAutoplay');
    this.set({ drawingAutoplay: on });
    void this.send({ name: 'switch', type: 'painting_autoplay', on }, () => this.set({ drawingAutoplay: !on }));
  }

  /** 대기 카드 요청: 실패하면 알리고 목록을 다시 받는다 */
  private async pendingCall(label: string, c: ServerCall, check?: (body: unknown) => string | null) {
    try {
      const body = await this.call(c);
      const err = check?.(body);
      if (err) throw new Error(err);
      return true;
    } catch (e) {
      this.fail(`${label}하지 못했습니다`, e);
      void this.loadPending();
      return false;
    }
  }

  acceptPending(id: string) {
    const p = this.d.pending.find((x) => x.id === id);
    if (!p) return;
    if (p.kind === 'quest') {
      void this.pendingCall('퀘스트를 수락', { method: 'POST', path: '/streamer/submit/quest/accept/{quest}', vars: { quest: id.slice(2) }, form: { hash: '{hash}' } });
      return;
    }
    if (p.kind === 'video') void this.decideVideo(id, true);
    if (p.kind === 'drawing') void this.decideDrawing(id, true);
  }

  rejectPending(id: string) {
    const p = this.d.pending.find((x) => x.id === id);
    if (!p) return;
    if (p.kind === 'quest') {
      this.dropPending(id);
      void this.pendingCall('퀘스트를 거절', { method: 'POST', path: '/streamer/submit/quest/reject/{quest}', vars: { quest: id.slice(2) }, form: { hash: '{hash}' } });
      return;
    }
    if (p.kind === 'video') void this.decideVideo(id, false);
    if (p.kind === 'drawing') void this.decideDrawing(id, false);
  }

  /** 영상 수락: forward(p=forward_data) / 거절: deny/{time}. 그다음 broadcast(p=time, s=1|2) */
  private async decideVideo(id: string, allow: boolean) {
    const ref = this.videoRefs.get(id);
    if (!ref) return this.dropPending(id);
    const first: ServerCall = allow
      ? { method: 'POST', path: '/streamer/submit/alert/forward/{hash}', form: { p: ref.forward } }
      : { method: 'POST', path: '/streamer/submit/alert/deny/{time}', vars: { time: ref.time }, form: {} };
    await this.decide(id, ref, this.videoRefs, allow ? '영상을 수락' : '영상을 거절', first, allow);
  }

  resolveQuest(id: string, success: boolean) {
    void this.pendingCall(success ? '퀘스트를 성공 처리' : '퀘스트를 실패 처리', {
      method: 'POST',
      path: '/streamer/submit/quest/finalize/{quest}',
      vars: { quest: id.slice(2) },
      form: { hash: '{hash}', quest_result: success ? 1 : 0 },
    });
  }

  /** 상자 번호는 1부터 */
  pickLuckyBox(id: string, box: number) {
    void this.pendingCall('럭키박스를 열', { method: 'POST', path: '/streamer/submit/luckybox/finalize/{box}', vars: { box: id.slice(3) }, form: { hash: '{hash}', box_num: box } });
  }

  startPlay(id: string) {
    void this.pendingCall(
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
    const p = this.d.pending.find((x) => x.id === id);
    if (!p || p.kind !== 'play') return;
    void this.pendingCall(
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
    void this.pendingCall('플레이를 포기', { method: 'POST', path: '/streamer/submit/playbox/giveup/{play}?hash={hash}', vars: { play: id.slice(3) } });
  }

  // ------------------------------------------------------------------ 게임 후원·치지직 이모지

  private async loadGames() {
    const session = this.session;
    const since = this.seq;
    try {
      const snap = gamesFrom(await this.call({ method: 'POST', path: '/service/fetch/gamedonation/{hash}', form: {} }));
      if (session !== this.session) return;
      // 요청하는 동안 웹소켓으로 받은 게임 후원은 남긴다. 탭 최대 개수까지만
      const ids = new Set(snap.map((g) => g.id));
      const newer = this.gameRecords.filter((g) => !ids.has(g.id) && this.touchedAfter(g.id, since));
      this.gameRecords = keepPerTab([...newer, ...snap]);
      this.set((s) => ({ donations: keepPerTab([...s.donations.filter((d) => d.kind !== 'game'), ...this.gameRecords]) }));
    } catch (e) {
      if (session === this.session) this.fail('게임 후원 목록을 받지 못했습니다', e);
    }
  }

  private async loadEmojis() {
    const session = this.session;
    try {
      const emojis = chzzkEmojisFrom(await this.call({ method: 'GET', path: '/dapi/streamer/chzzk_get_emoji_packs/{hash}' }));
      if (session === this.session) this.set({ emojis });
    } catch {
      /* 이모지 없이 글자로 보여 준다 */
    }
  }

  // ------------------------------------------------------------------ 뽑기 (룰렛 v2)

  private async loadDraw() {
    const session = this.session;
    try {
      const r = drawFromList(await this.call({ method: 'GET', path: '/streamer/fetch/roulette_v2/list/{hash}' }));
      if (session !== this.session) return;
      // 뽑기 탭 배지: 전에 받은 기록에 없던 뽑기 수만큼 올린다 (로그인 뒤 처음 받은 기록은 세지 않는다)
      const before = new Set(this.drawRecords.map((d) => d.id));
      const added = this.drawLoaded ? r.records.filter((d) => d.id.startsWith('rv2:') && !before.has(d.id)).length : 0;
      this.drawLoaded = true;
      this.drawRecords = r.records;
      this.set((s) => ({
        drawBoards: r.boards,
        donations: keepPerTab([...s.donations.filter((d) => d.kind !== 'draw'), ...r.records]),
        ...(added ? { unseen: { ...s.unseen, draw: s.unseen.draw + added } } : {}),
      }));
    } catch (e) {
      if (session === this.session) this.fail('뽑기 기록을 받지 못했습니다', e);
    }
  }

  completeDraws(ids: string[]) {
    const idx = ids.filter((i) => i.startsWith('rv2:')).map((i) => i.slice(4));
    if (!idx.length) return;
    this.set((s) => ({ donations: s.donations.map((d) => (ids.includes(d.id) ? { ...d, completed: true } : d)) }));
    void (async () => {
      try {
        await this.call({ method: 'POST', path: '/dapi/streamer/submit/roulette_v2/reward_check/{hash}', form: { target: idx.join(',') } });
      } catch (e) {
        this.fail('완료 처리하지 못했습니다', e);
      }
      await this.loadDraw();
    })();
  }

  async searchDraws(q: DrawSearchQuery): Promise<DrawSearchResult> {
    try {
      const body = await this.call({
        method: 'POST',
        path: '/dapi/streamer/submit/roulette_v2/search/{hash}',
        form: { hash: q.boardId === 'all' ? '' : q.boardId, category: DRAW_CATEGORY[q.field], from: q.from, to: q.to, keyword: q.keyword.trim() },
      });
      const r = drawFromList(body);
      return { items: r.records.sort((a, b) => b.createdAt - a.createdAt), overLimit: r.overLimit };
    } catch (e) {
      this.fail('뽑기 검색에 실패했습니다', e);
      return { items: [], overLimit: false };
    }
  }

  // ------------------------------------------------------------------ 투네애드

  private async loadAds() {
    const session = this.session;
    try {
      const ads = adsFrom(await this.call({ method: 'GET', path: '/service/toonadlist/{hash}' }));
      if (session === this.session) this.set({ ads });
    } catch (e) {
      if (session === this.session) this.fail('투네애드 목록을 받지 못했습니다', e);
    }
  }

  private onAd(raw: Record<string, unknown>, finished: boolean) {
    const ad = adFrom(finished ? { ...raw, data_type: 1 } : raw);
    if (!ad) return;
    this.set((s) => ({ ads: [ad, ...s.ads.filter((a) => a.id !== ad.id)] }));
  }

  private async adState(id: string, play: boolean) {
    const body = (await this.call({ method: 'POST', path: '/service/toonaad/manual/changed/state/{state}/{hash}', vars: { state: play ? 1 : 2 }, form: { hash: id } })) as { code?: unknown } | null;
    const code = Number(body?.code ?? 200);
    if (code !== 200) throw new Error(AD_ERROR[code] ?? (play ? '광고를 재생하지 못했습니다. 다시 시도해 주세요.' : '데이터 처리 중 문제가 발생했습니다.'));
  }

  playAd(id: string) {
    const ad = this.d.ads.find((a) => a.id === id);
    if (!ad || ad.playedAt) return;
    void (async () => {
      try {
        await this.adState(id, true);
        this.toast(`광고를 재생합니다: ${ad.title}`);
        this.set((s) => ({ ads: s.ads.map((a) => (a.id === id ? { ...a, playedAt: Date.now(), playable: false } : a)) }));
      } catch (e) {
        this.toast(errText(e), 'error', 4000);
      }
    })();
  }

  skipAd(id: string) {
    // 이미 재생한 광고는 건너뛸 수 없다 (목업과 같이 재생 전 광고만)
    const ad = this.d.ads.find((a) => a.id === id);
    if (!ad || ad.playedAt) return;
    void (async () => {
      try {
        await this.adState(id, false);
        this.set((s) => ({ ads: s.ads.filter((a) => a.id !== id) }));
      } catch (e) {
        this.toast(errText(e), 'error', 4000);
      }
    })();
  }

  setAdAutoPlay(on: boolean) {
    this.set({ adAutoPlay: on });
    void (async () => {
      try {
        await this.call({ method: 'POST', path: '/dapi/streamer/toonaad/autoplay', form: { advertise_autoplay: on ? 1 : 0, hash: '{hash}' } });
        if (!on) this.toast('광고 수동 재생 모드로 전환되었습니다.');
      } catch (e) {
        this.set({ adAutoPlay: !on });
        this.fail('자동 재생 설정을 바꾸지 못했습니다', e);
      }
    })();
  }

  // ------------------------------------------------------------------ 크루 후원 (통합 API + 로그인 토큰)

  private crewCall(c: Omit<ServerCall, 'base'>) {
    return this.call({ ...c, base: 'api' }).catch((e: unknown) => {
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

  /** 크루 조작 전 확인: 로그인 토큰이 없으면 누를 때마다 알린다 (불러오기는 조용히 건너뛴다) */
  private crewReady(): boolean {
    if (this.info?.hasToken) return true;
    this.toast('크루 후원은 [투네이션 로그인]으로 연결해야 사용할 수 있습니다. (웹 리모컨 주소 연결에는 로그인 토큰이 없습니다)', 'error', 6000);
    return false;
  }

  private async loadCrew() {
    if (!this.info?.hasToken) return;
    const session = this.session;
    try {
      const [live, conf] = await Promise.all([
        this.crewCall({ method: 'GET', path: '/crewdonation/creator/stream/broadcast' }),
        this.crewCall({ method: 'GET', path: '/crewdonation/creator/conf' }),
      ]);
      if (session !== this.session) return;
      this.crewLive = !!(live as { isLive?: unknown } | null)?.isLive;
      this.crewConf = (conf as Record<string, unknown> | null) ?? null;
      if (this.crewConf && 'isDonation' in this.crewConf) this.set((s) => ({ usage: { ...s.usage, crew: !!this.crewConf?.isDonation } }));
      await this.loadCrewManage();
      // 로그아웃 뒤 끝난 요청이 10초 확인 타이머를 다시 켜지 않게
      if (session !== this.session) return;
      this.watchCrew();
    } catch (e) {
      if (session === this.session) this.fail('크루 후원 정보를 받지 못했습니다', e);
    }
  }

  /**
   * 크루 방송 시작·종료와 점수는 웹소켓으로 오지 않는다. 크리에이터 페이지에서 방송을 시작·종료해도 리모컨이 알 수 있도록
   * 방송 중이 아니어도 10초마다 방송 여부와 방송 정보를 다시 받는다 (기존 앱은 크루 창을 열 때마다 다시 받았다)
   */
  private watchCrew() {
    clearInterval(this.crewTimer);
    this.crewTimer = setInterval(() => void this.syncCrew(), 10_000);
  }

  refreshCrew() {
    void this.syncCrew();
  }

  private crewSyncing = false;
  /** 이 리모컨에서 방송을 시작·종료할 때마다(요청 전후) 올린다. 그 사이에 받은 확인 결과는 버린다 */
  private crewOps = 0;
  /** 진행 중인 시작·종료 요청 수 (요청보다 먼저 끝난 확인도 버린다) */
  private crewBusy = 0;
  private async syncCrew() {
    if (!this.info?.hasToken || this.crewSyncing) return;
    this.crewSyncing = true;
    const op = this.crewOps;
    try {
      const live = await this.crewCall({ method: 'GET', path: '/crewdonation/creator/stream/broadcast' });
      if (op !== this.crewOps || this.crewBusy) return;
      const isLive = !!(live as { isLive?: unknown } | null)?.isLive;
      const was = this.crewLive;
      this.crewLive = isLive;
      if (was !== isLive) {
        if (isLive) {
          this.set((s) => ({ crew: { ...s.crew, result: undefined } }));
          this.toast('크루 방송이 시작되었습니다. (크리에이터 페이지 등 다른 곳에서 시작)');
        } else {
          this.set((s) => ({ crew: { ...s.crew, liveSince: undefined } }));
          this.toast('크루 방송이 종료되었습니다. (크리에이터 페이지 등 다른 곳에서 종료)');
        }
      }
      await this.loadCrewManage();
    } catch {
      /* 다음 확인 때 다시 받는다 */
    } finally {
      this.crewSyncing = false;
    }
  }

  private async loadCrewManage() {
    const session = this.session;
    const r = (await this.crewCall({ method: 'GET', path: '/crewdonation/creator/stream/manage' })) as { streamInfo?: Record<string, unknown> | null } | null;
    if (session !== this.session) return;
    this.crewStream = r?.streamInfo ?? null;
    let crew: CrewState = crewFromManage(r, this.d.crew, this.crewLive);
    if (this.crewLive && this.crewStream?.streamId !== undefined) {
      try {
        const h = await this.crewCall({ method: 'GET', path: '/crewdonation/creator/stream/adjust/history/{stream}?pageNo=1&pageSize=100', vars: { stream: String(this.crewStream.streamId) } });
        crew = { ...crew, logs: crewLogsFrom(h, crew.members) };
      } catch {
        /* 내역 없이 둔다 */
      }
    }
    if (session !== this.session) return;
    this.set({ crew });
  }

  startCrew() {
    if (!this.crewReady()) return;
    const blocks = startBlockers({ usageMaster: this.d.usageMaster, usageCrew: this.d.usage.crew, crew: this.d.crew });
    if (blocks.length) return this.toast(START_BLOCK_MESSAGE[blocks[0]], 'error');
    if (!this.crewStream) return this.toast('크리에이터 페이지 > 위젯 > 크루 후원에서 방송 정보를 먼저 설정해 주세요.', 'error', 5000);
    const members = this.d.crew.members.filter((m) => m.joined).map((m) => m.id);
    const session = this.session;
    void (async () => {
      try {
        await this.crewRequest({ method: 'POST', path: '/crewdonation/creator/stream/broadcast', json: crewStartBody(this.crewStream!, members) });
        if (session !== this.session) return;
        this.crewLive = true;
        this.set((s) => ({ crew: { ...s.crew, liveSince: Date.now(), result: undefined, totalCash: 0, logs: [] } }));
        await this.loadCrewManage();
        if (session !== this.session) return;
        this.watchCrew();
      } catch (e) {
        if (session === this.session) this.fail('크루 방송을 시작하지 못했습니다', e);
      }
    })();
  }

  endCrew() {
    if (!this.crewReady() || !isCrewLive(this.d.crew)) return;
    void this.finishCrew();
  }

  /** 방송 시작·종료 요청: 요청 중이거나 요청 중에 시작한 확인(syncCrew)의 결과를 버린다 ('다른 곳에서 종료' 오알림 방지) */
  private async crewRequest(c: Omit<ServerCall, 'base'>) {
    this.crewOps++;
    this.crewBusy++;
    try {
      return await this.crewCall(c);
    } finally {
      this.crewBusy--;
      this.crewOps++;
    }
  }

  private async finishCrew() {
    const session = this.session;
    try {
      const result = await this.crewRequest({ method: 'DELETE', path: '/crewdonation/creator/stream/broadcast' });
      if (session !== this.session) return false;
      this.crewLive = false;
      this.watchCrew();
      this.set((s) => ({ crew: { ...s.crew, liveSince: undefined, result: crewEndResult(result, s.crew) } }));
      return true;
    } catch (e) {
      if (session === this.session) this.fail('크루 방송을 종료하지 못했습니다', e);
      return false;
    }
  }

  adjustCrew(memberId: string, field: 'score' | 'contribution', delta: number) {
    if (!this.crewReady()) return;
    const c = this.d.crew;
    const m = c.members.find((x) => x.id === memberId);
    if (!m || !isCrewLive(c) || !this.crewStream) return this.toast('방송 중에만 수정할 수 있습니다.', 'error');
    const check = validateManual(field, m[field], delta < 0 ? -1 : 1, String(Math.abs(delta)));
    if (!check.ok) return this.toast(check.error, 'error');
    void (async () => {
      try {
        await this.crewCall({
          method: 'PUT',
          path: '/crewdonation/creator/stream/adjust/{member}',
          vars: { member: memberId },
          json: { streamId: this.crewStream!.streamId, adjustTarget: field === 'score' ? 'SCORE' : 'CONTRIBUTION', adjustAmount: Math.abs(delta), type: delta < 0 ? 'MINUS' : 'PLUS' },
        });
        await this.loadCrewManage();
        this.toast('반영되었습니다.');
      } catch (e) {
        this.fail('점수를 수정하지 못했습니다', e);
      }
    })();
  }

  /** 크루 후원 켜기/끄기: 크루 설정(isDonation)을 바꾼다. 방송 중에 끄면 방송을 먼저 끝낸다 (화면에서 확인을 받는다) */
  private async switchCrew(on: boolean) {
    if (!this.crewReady()) return;
    const session = this.session;
    this.set((s) => ({ usage: { ...s.usage, crew: on } }));
    try {
      if (!on && this.crewLive) {
        if (!(await this.finishCrew())) throw new Error('방송 종료 실패');
        await new Promise((r) => setTimeout(r, 500));
      }
      await this.crewCall({ method: 'PUT', path: '/crewdonation/creator/conf', json: crewConfBody(this.crewConf, on) });
      if (this.crewConf) this.crewConf = { ...this.crewConf, isDonation: on };
    } catch (e) {
      if (session !== this.session) return;
      this.set((s) => ({ usage: { ...s.usage, crew: !on } }));
      this.fail('크루 후원 사용을 바꾸지 못했습니다', e);
    }
  }

  // ------------------------------------------------------------------ 기존 알림창 키 연동과 겹치지 않게

  setLiveStatus(live: RemoteData['live']) {
    this.set({ live });
  }
}

function emptyCrew(): CrewState {
  return { members: [], event: { on: false, score: 1, contribution: 1 }, goal: { on: false, score: 0 }, totalCash: 0, logs: [] };
}

function keepPerTab(items: Donation[]): Donation[] {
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

const accOf = (donorId: string) => (donorId.startsWith('acc:') ? donorId.slice(4) : '');
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** 서버 응답에서 사람이 읽을 문구 (없으면 응답 모양) */
const serverText = (b: unknown) => {
  const o = b as { message?: unknown; code?: unknown } | null;
  if (o && typeof o === 'object') return `${o.code !== undefined ? `code ${String(o.code)} ` : ''}${typeof o.message === 'string' ? o.message.slice(0, 80) : ''}`.trim() || '알 수 없는 응답';
  return typeof b === 'string' ? b.slice(0, 80) : '응답 없음';
};

const READ_NOTICES_KEY = 'toona.readNotices';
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
