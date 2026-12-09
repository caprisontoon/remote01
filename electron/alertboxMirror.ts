// 재생 중인 후원 표시용 '숨은 통합 알림창' (기획서 p46).
// 화면(serverBackend)이 server:alertboxStart(통합 알림창 주소)로 켜고, main.ts가 결과를 server:event로 화면에 보낸다.
//
// 왜 이렇게 하나: 서버는 '지금 방송 화면에서 재생 중인 알림'을 알려 주지 않는다. 그래서 크리에이터의 통합 알림창 페이지를
// 보이지 않는 창(소리 끔)으로 하나 더 열고, 알림창이 지금 보여 주는 알림(Vue 컴포넌트 .content-alertbox 의
// CurrentAlert.Object = 서버 패킷)을 0.5초마다 읽는다 (READ 스크립트).
//  - 알림창은 OBS의 알림창과 같은 패킷을 같은 순간에 받고 같은 설정(길이·TTS)으로 재생하므로 거의 같이 움직인다.
//  - 알림창이 서버로 보내는 것은 받은 패킷 확인(#message)과 오류 기록뿐이라 하나 더 열어도 후원 처리가 두 번 되지 않는다
//    (2026-12-04 content_alertbox.js 분석).
//  - 저장 공간을 따로 써서(persist:toona-alertbox) 알림창의 대기열 저장값이 다른 곳과 섞이지 않는다.
//  - 알림창 페이지 구조(Vue 내부 이름)에 기대므로, 투네이션이 알림창을 고치면 READ 스크립트도 확인해야 한다.
import { BrowserWindow } from 'electron';

/** 지금 재생 중인 알림 (화면은 이것으로 후원 리스트의 '재생 중' 표시를 맞춘다) */
export interface AlertboxPlaying {
  time: string;
  donateTime: string;
  replayData: string;
  code: number;
  codeEx: number;
  name: string;
  amount: number;
  codeName: string;
  arrivedAt: number;
}

/** 통합 알림창 전용 저장 공간 (권한 설정도 이 이름으로 한다) */
export const ALERTBOX_PARTITION = 'persist:toona-alertbox';

/** 읽기 한 번이 이보다 오래 걸리면 알림창이 멈춘 것으로 본다 */
const POLL_HUNG_MS = 10_000;

export type AlertboxState = { state: 'off' } | { state: 'loading' } | { state: 'ready' } | { state: 'error'; message: string };

const READ = `(() => {
  const roots = [document.querySelector('.content-alertbox'), ...document.querySelectorAll('[class]')];
  let vm = null;
  for (const el of roots) {
    const v = el && el.__vue__;
    if (v && ('manager' in v || 'CurrentAlert' in v)) { vm = v; break; }
  }
  if (!vm) return { ready: false };
  // 알림창 대기열에 들어오는 알림마다 받은 시각을 붙여 둔다 (보이지 않는 속성이라 알림창 저장값·동작에 영향 없음).
  // 알림창은 스킵할 때 아직 보여 주지 않은 다음 알림을 버리기도 해 받은 순서만으로는 어긋나므로, 받은 시각으로 리스트와 맞춘다
  const sm = vm.manager && vm.manager.scheduleManager;
  if (sm && !sm.__tnStamp) {
    const stamp = (e) => { try { if (e && typeof e === 'object' && !e.__tnAt) Object.defineProperty(e, '__tnAt', { value: Date.now(), configurable: true }); } catch (x) {} };
    for (const k of ['push', 'unshift']) {
      const orig = sm[k];
      if (typeof orig === 'function') sm[k] = function (e) { stamp(e); return orig.apply(this, arguments); };
    }
    sm.__tnStamp = true;
  }
  // 알림이 저절로 끝난 직후(알림 사이 1초)에 온 스킵은 아직 보여 주지 않은 다음 알림을 버린다.
  // 이때 방송 화면(OBS)의 알림창이 조금 늦게 끝나는 중이었다면 그쪽은 지금 알림을 넘겨, 두 알림창이 한 칸 어긋날 수 있다
  const m = vm.manager;
  if (m && typeof m.CleanupAlert === 'function' && !m.__tnEnd) {
    const cleanup = m.CleanupAlert;
    m.CleanupAlert = function () {
      const now = Date.now();
      if (this.pCurrentAlert) window.__tnLastEnd = now;
      else if (window.__tnLastEnd && now - window.__tnLastEnd < 800) window.__tnAmbig = (window.__tnAmbig || 0) + 1;
      return cleanup.apply(this, arguments);
    };
    m.__tnEnd = true;
  }
  const a = vm.CurrentAlert;
  const o = a && a.Object;
  const ambig = window.__tnAmbig || 0;
  if (!o) return { ready: true, ambig, playing: null };
  const c = o.content || {};
  // 알림창이 받는 패킷은 맨 위에 시각이 없고 replay_data(base64 JSON) 안에만 donate_time이 있다 (2026-12-07 연동 기록).
  // 숫자로 읽으면 끝자리가 바뀌므로 글자 그대로 꺼낸다
  let rdTime = '';
  try {
    const rd = o.replay_data;
    const text = typeof rd === 'string' ? atob(rd.replace(/-/g, '+').replace(/_/g, '/')) : rd ? JSON.stringify(rd) : '';
    const m = /"donate_time"\\s*:\\s*"?(\\d+)/.exec(text);
    if (m) rdTime = m[1];
  } catch (e) {}
  return { ready: true, ambig, playing: {
    time: o.time == null ? '' : String(o.time),
    donateTime: o.donate_time != null ? String(o.donate_time) : rdTime,
    replayData: '',
    keys: Object.keys(o).join(','),
    code: Number(o.code) || 0,
    codeEx: Number(o.code_ex) || 0,
    name: c.name == null ? '' : String(c.name),
    amount: Number(c.amount) || 0,
    codeName: a.CodeName ? String(a.CodeName) : '',
    arrivedAt: Number(o.__tnAt) || 0,
  } };
})()`;

export class AlertboxMirror {
  private win: BrowserWindow | null = null;
  private timer?: ReturnType<typeof setInterval>;
  private retry?: ReturnType<typeof setTimeout>;
  private url = '';
  private last = '';
  private notReadyCount = 0;
  private ambig = 0;
  /** 진행 중인 읽기 (시작 시각). 알림창이 바쁘면 읽기가 밀리므로, 끝나기 전에는 다음 읽기를 보내지 않는다 */
  private inflight: { at: number } | null = null;

  constructor(
    private onPlaying: (p: AlertboxPlaying | null) => void,
    private onState: (s: AlertboxState) => void,
    private record: (text: string) => void,
  ) {}

  start(url: string) {
    this.stop();
    const u = url.trim();
    if (!u) return;
    try {
      if (!/^https?:$/.test(new URL(u).protocol)) throw new Error();
    } catch {
      return this.onState({ state: 'error', message: '통합 알림창 주소 형식이 아닙니다.' });
    }
    this.url = u;
    this.open();
  }

  private open() {
    this.onState({ state: 'loading' });
    // 오프스크린 렌더링: 창을 보여 주지 않아도 화면 그리기(requestAnimationFrame)가 계속 돈다.
    // 숨긴 창(show:false)은 그리기가 멈춰 룰렛처럼 애니메이션이 끝나야 넘어가는 알림이 진행되지 않을 수 있다
    const win = new BrowserWindow({
      show: false,
      width: 960,
      height: 540,
      webPreferences: { offscreen: true, partition: ALERTBOX_PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    this.win = win;
    win.webContents.setFrameRate(30);
    win.webContents.setAudioMuted(true);
    // 알림창 안의 링크·팝업은 열지 않는다
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('did-fail-load', (_e, code, desc, _url, isMain) => {
      if (!isMain || code === -3) return;
      this.record(`통합 알림창 불러오기 실패: ${desc}`);
      this.onState({ state: 'error', message: `통합 알림창을 열지 못했습니다 (${desc}). 30초 뒤 다시 시도합니다.` });
      this.scheduleRetry();
    });
    win.webContents.on('render-process-gone', () => {
      this.record('통합 알림창이 멈춰 다시 엽니다');
      this.scheduleRetry(3000);
    });
    void win.loadURL(this.url);
    this.record('통합 알림창(재생 중인 후원 표시용)을 열었습니다');
    this.last = '';
    this.notReadyCount = 0;
    this.ambig = 0;
    this.inflight = null;
    this.timer = setInterval(() => this.tick(), 500);
  }

  private scheduleRetry(ms = 30_000) {
    const url = this.url;
    this.close();
    clearTimeout(this.retry);
    this.retry = setTimeout(() => {
      if (this.url === url) this.open();
    }, ms);
  }

  private tick() {
    if (this.inflight) {
      // 10초 넘게 답이 없으면 알림창이 멈춘 것으로 보고 다시 연다
      if (Date.now() - this.inflight.at > POLL_HUNG_MS) {
        this.record('통합 알림창이 10초 넘게 응답하지 않아 다시 엽니다');
        this.scheduleRetry(3000);
      }
      return;
    }
    void this.poll();
  }

  private async poll() {
    const win = this.win;
    if (!win || win.isDestroyed() || win.webContents.isLoading()) return;
    const mine = { at: Date.now() };
    this.inflight = mine;
    let r: { ready: boolean; ambig?: number; playing?: AlertboxPlaying | null } | null = null;
    try {
      r = await win.webContents.executeJavaScript(READ, true);
    } catch {
      r = null;
    } finally {
      if (this.inflight === mine) this.inflight = null;
    }
    // 기다리는 동안 창을 닫거나 다시 열었으면 이전 창의 결과는 버린다
    if (this.win !== win) return;
    if (!r || !r.ready) {
      // 20초 넘게 알림창을 찾지 못하면 주소가 맞는지 안내
      if (++this.notReadyCount === 40) this.onState({ state: 'error', message: '통합 알림창 화면을 찾지 못했습니다. 주소가 통합 알림창 주소인지 확인해 주세요.' });
      return;
    }
    if (this.notReadyCount !== 0 || this.last === '') {
      this.notReadyCount = 0;
      this.onState({ state: 'ready' });
    }
    if ((r.ambig ?? 0) > this.ambig) {
      this.ambig = r.ambig ?? 0;
      this.record('알림이 끝난 직후 스킵이 와서 방송 화면 알림창과 한 칸 어긋났을 수 있습니다');
    }
    const key = JSON.stringify(r.playing ?? null);
    if (key === this.last) return;
    this.last = key;
    this.onPlaying(r.playing ?? null);
  }

  private close() {
    clearInterval(this.timer);
    this.timer = undefined;
    this.inflight = null;
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
  }

  stop() {
    clearTimeout(this.retry);
    const wasOpen = !!this.win;
    this.close();
    this.url = '';
    if (wasOpen) this.onPlaying(null);
    this.onState({ state: 'off' });
  }
}
