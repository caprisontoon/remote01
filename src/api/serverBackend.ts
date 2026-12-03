// 투네이션 서버(개발 서버) 연동 백엔드 — 1단계.
// 실데이터: 로그인, 후원 리스트(알림 목록 + 실시간), 퀵 제어(일시정지·건너뛰기), 다시 재생, 차단,
//          볼륨, 후원 사용, 알림 설정, 영상 설정. 다른 기기·크리에이터 페이지에서 바뀐 설정도 실시간으로 받는다.
// 그 밖의 위젯(대기 중인 후원·투표·크루·투네애드·뽑기 잔여·채팅)은 2단계 전까지 목업 동작을 그대로 쓴다.
import { MockBackend } from './mock';
import type { DesktopBridge } from '../platform';
import type { RemoteData } from '../state/data';
import type { Store } from '../state/store';
import type { AlertKey, Donation, QuickKind, UsageKey, VolumeKey } from '../types';
import { LIST_LIMIT, tabOf } from '../lib/donation';
import {
  ALERT_FIELD,
  PAUSE_TYPE,
  REMOTE_CANCEL,
  SKIP_PATH,
  USAGE_FIELDS,
  VOLUME_FIELD,
  alertListToDonations,
  configToState,
  isProductionHost,
  remotePacketToState,
  socketToDonation,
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

  constructor(store: Store<RemoteData>, private srv: Server) {
    super(store);
  }

  // ------------------------------------------------------------------ 세션

  boot() {
    this.offEvent?.();
    this.offEvent = this.srv.onEvent((ev) => this.onEvent(ev));
    void (async () => {
      this.info = await this.srv.info();
      if (this.info.loggedIn) await this.enterServer();
      else this.setPhase('login');
    })();
  }

  async serverLogin(kind: 'web' | 'key' | 'controller', value?: string) {
    const r = kind === 'web' ? await this.srv.loginWeb() : kind === 'key' ? await this.srv.loginKey(value ?? '') : await this.srv.loginController(value ?? '');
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

  private leave(message?: string) {
    this.stop();
    this.set((s) => ({ session: { ...s.session, phase: 'login', user: undefined, showAd: false }, live: { state: 'off' }, donations: [], playingIds: [] }));
    if (message) this.toast(message, 'error', 4000);
  }

  private async enterServer() {
    this.info = await this.srv.info();
    const host = new URL(this.info.host).host;
    const how = this.info.method === 'apikey' ? 'API 키' : this.info.method === 'controller' ? '웹 리모컨 주소' : '웹 로그인';
    const prod = isProductionHost(this.info.host);
    this.set((s) => ({
      session: { ...s.session, phase: 'ready', user: { nickname: this.info?.linktag || '투네이션 계정', loginMethod: `${host} · ${how}` }, showAd: false },
      notice: prod
        ? { text: `[운영 서버] ${host}에 연결되었습니다. 일시정지·볼륨·후원 사용 등 조작이 실제 방송에 바로 반영됩니다.` }
        : { text: `투네이션 서버(${host})에 연결되었습니다. 후원 리스트·퀵 제어·볼륨·후원 사용·알림 설정이 실제 데이터로 동작합니다.` },
      // 아직 연동하지 않은 위젯의 가상 데이터는 비운다
      donations: [],
      pending: [],
      playingIds: [],
      unseen: { all: 0, game: 0, draw: 0 },
      alarms: [],
      ads: [],
      chat: [],
      live: { state: 'connecting' },
    }));
    this.playQueue = [];
    this.start();
    await this.reload();
    void this.srv.connect();
  }

  async serverReload() {
    await this.reload();
    this.toast('서버에서 다시 받았습니다.');
  }

  /** 알림 목록·리모컨 설정·차단 목록을 다시 받는다 */
  async reload() {
    const [list, conf, blocks] = await Promise.allSettled([this.srv.fetch('alertList'), this.srv.fetch('remoteConfig'), this.srv.fetch('blockList')]);
    if (list.status === 'fulfilled') {
      const items = alertListToDonations(list.value.body);
      this.set({ donations: keepPerTab(items) });
      if (list.value.status !== 200 || (!items.length && !Array.isArray((list.value.body as { list?: unknown })?.list))) {
        this.toast(`알림 목록 응답을 읽지 못했습니다 (HTTP ${list.value.status}). 설정 > 투네이션 연동에서 연동 기록을 저장해 전달해 주세요.`, 'error', 5000);
      }
    } else this.toast(`알림 목록을 받지 못했습니다: ${errText(list.reason)}`, 'error', 5000);
    if (conf.status === 'fulfilled') this.set((s) => configToState(conf.value.body, s));
    else this.toast(`리모컨 설정을 받지 못했습니다: ${errText(conf.reason)}`, 'error', 5000);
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

  // ------------------------------------------------------------------ 실시간

  private onEvent(ev: ServerEvent) {
    if (ev.type === 'forceLogout') return this.leave(ev.message);
    if (ev.type === 'socket') {
      if (ev.state === 'open') this.set({ live: { state: 'connected', since: Date.now(), received: this.received } });
      else if (ev.state === 'connecting') this.set({ live: { state: 'connecting' } });
      else this.set({ live: { state: 'error', message: ev.message ?? '연결이 끊겼습니다.', retrying: true } });
      return;
    }
    const msg = ev.data;
    if (!msg || typeof msg !== 'object') return;
    const m = msg as Record<string, unknown>;
    if ('remote_sync' in m) return void this.reload();
    if ('remote' in m) {
      const code = Number(m.code);
      if (code === REMOTE_CANCEL) return;
      const patch = remotePacketToState(code, m.value, this.d);
      if (patch && !this.isEcho(patch)) this.set(patch);
      return;
    }
    const d = socketToDonation(m);
    if (d) {
      this.received++;
      this.addToList([d], false);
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
    // 크루 후원은 크루 API(2단계)와 함께 연동한다. 지금은 리모컨 안에서만 바뀐다
    if (key === 'crew') return super.setUsage(key, on);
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

  // ------------------------------------------------------------------ 기존 알림창 키 연동과 겹치지 않게

  setLiveStatus(live: RemoteData['live']) {
    this.set({ live });
  }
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
