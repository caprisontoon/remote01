// 앱 전체 상태 연결.
// 메인 창(leader)이 백엔드와 상태를 갖고, 분리된 위젯 창(follower)은 상태를 받아 그리고 동작만 요청한다.
// 그래서 분리된 창도 메인 창과 같은 데이터·테마를 실시간으로 공유한다 (p19 독립창 속성 유지).
// 백엔드: 데이터 연결이 '투네이션 서버'면 ServerBackend(api/serverBackend.ts), 아니면 MockBackend(api/mock.ts).
// 화면은 어느 쪽인지 몰라도 된다 — 모두 api.xxx(RemoteBackend, api/backend.ts)로 부른다.
import type { BackendMethod, RemoteBackend } from '../api/backend';
import { MockBackend, initialData } from '../api/mock';
import { ServerBackend } from '../api/serverBackend';
import { KEEP_LOGIN_KEY, SETTINGS_KEY, safeGet } from '../api/localStore';
import { dataSource } from '../lib/dataSource';
import { desktop } from '../platform';
import type { Preset, Settings, Tiles } from '../types';
import { DEFAULT_SETTINGS, type RemoteData } from './data';
import { FILTERS_VERSION, migrateFilters } from '../lib/donation';
import { createStore } from './store';
import { normalize } from '../layout/grid';

export type Api = RemoteBackend & { updateSettings(patch: Partial<Settings>): void };

type Msg =
  | { type: 'hello' }
  // from: 보낸 주 창(리더) — 웹에서 리모컨 탭을 둘 열면 리더가 둘이라, 다른 창은 처음 들은 리더 하나만 따른다
  | { type: 'state'; data: RemoteData; settings: Settings; from?: string }
  // 바뀐 항목만 (채팅처럼 자주 바뀌는 값 때문에 매번 전체를 보내면 다른 창이 통째로 다시 그려진다)
  | { type: 'patch'; data: Partial<RemoteData>; settings?: Settings; from?: string }
  // id는 창마다 다른 앞머리를 붙인다 (창마다 1부터 세면 다른 창의 결과를 자기 것으로 받는다)
  | { type: 'call'; id: string; method: BackendMethod | 'updateSettings'; args: unknown[]; to?: string }
  | { type: 'result'; id: string; value: unknown; error?: string };

export const detachedWidgetId = (() => {
  if (typeof location === 'undefined') return null;
  const m = /^#\/widget\/(\w+)/.exec(location.hash);
  return m ? m[1] : null;
})();
/** 벽지 관리창 (#/wallpaper): 메인 창의 상태를 받아 쓰는 창 */
export const isWallpaperWindow = typeof location !== 'undefined' && location.hash.startsWith('#/wallpaper');
export const role: 'leader' | 'follower' = detachedWidgetId || isWallpaperWindow ? 'follower' : 'leader';

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* noop */
  }
}

export const dataStore = createStore<RemoteData>(initialData());
const savedSettings = load(SETTINGS_KEY, DEFAULT_SETTINGS);
export const settingsStore = createStore<Settings>({
  ...savedSettings,
  filters: migrateFilters(savedSettings.filters, savedSettings.filtersVersion),
  filtersVersion: FILTERS_VERSION,
});

/** 초기 노출 위젯: 후원 리스트, 퀵 제어 (p20) */
export const DEFAULT_TILES: Tiles = {
  donations: { x: 0, y: 0, w: 1, h: 0.8 },
  quick: { x: 0, y: 0.8, w: 1, h: 0.2 },
};

export interface LayoutState {
  tiles: Tiles;
  presets: Preset[];
  activePresetId: string | null;
}
// 저장된 배치가 손상됐으면(겹침·빈 곳) 불러올 때 고친다
const savedLayout = load<LayoutState>('toona.layout', { tiles: DEFAULT_TILES, presets: [], activePresetId: null });
export const layoutStore = createStore<LayoutState>({ ...savedLayout, tiles: normalize(savedLayout.tiles ?? DEFAULT_TILES) });
if (role === 'leader') layoutStore.subscribe(() => save('toona.layout', layoutStore.get()));

// ---------------------------------------------------------------- 창 간 메시지

const channel = (() => {
  if (desktop) return desktop.sync;
  if (typeof BroadcastChannel === 'undefined') return { post() {}, on: () => () => {} };
  const bc = new BroadcastChannel('toona-sync');
  return {
    post: (msg: unknown) => bc.postMessage(msg),
    on: (cb: (msg: unknown) => void) => {
      const h = (e: MessageEvent) => cb(e.data);
      bc.addEventListener('message', h);
      return () => bc.removeEventListener('message', h);
    },
  };
})();

let api: Api;

if (role === 'leader') {
  // 데이터 연결: 설치형에서 '투네이션 서버'를 고르면 실제 서버(개발 서버)와 통신한다
  const backend = dataSource === 'server' && desktop?.server ? new ServerBackend(dataStore, desktop.server) : new MockBackend(dataStore);
  const updateSettings = (patch: Partial<Settings>) => settingsStore.set(patch);
  api = Object.assign(backend, { updateSettings }) as unknown as Api;
  // bind: 컴포넌트에서 api.method를 떼어 써도 동작하도록 (BaseBackend에서 물려받은 메서드 포함)
  for (let proto = Object.getPrototypeOf(backend); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    for (const key of Object.getOwnPropertyNames(proto)) {
      if (key === 'constructor' || Object.prototype.hasOwnProperty.call(api, key)) continue;
      const fn = (backend as unknown as Record<string, unknown>)[key];
      if (typeof fn === 'function') (api as unknown as Record<string, unknown>)[key] = fn.bind(backend);
    }
  }

  const leaderId = Math.random().toString(36).slice(2, 10);
  // 웹: 이 창이 연 위젯 팝업이 (다른 리모컨 탭이 아니라) 이 창을 따르도록 id를 알려 둔다 (팔로워가 window.opener로 읽는다)
  if (typeof window !== 'undefined') (window as unknown as { __toonaLeaderId?: string }).__toonaLeaderId = leaderId;
  let queued = false;
  let full = true;
  let sentData: RemoteData | null = null;
  let sentSettings: Settings | null = null;
  const broadcast = (all = false) => {
    if (all) full = true;
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      const data = dataStore.get();
      const settings = settingsStore.get();
      if (full || !sentData) {
        channel.post({ type: 'state', data, settings, from: leaderId } satisfies Msg);
      } else {
        const patch: Partial<RemoteData> = {};
        let changed = false;
        for (const k of Object.keys(data) as (keyof RemoteData)[]) {
          if (data[k] !== sentData[k]) {
            (patch as Record<string, unknown>)[k] = data[k];
            changed = true;
          }
        }
        const settingsChanged = settings !== sentSettings;
        if (changed || settingsChanged) channel.post({ type: 'patch', data: patch, from: leaderId, ...(settingsChanged ? { settings } : {}) } satisfies Msg);
      }
      full = false;
      sentData = data;
      sentSettings = settings;
    });
  };
  dataStore.subscribe(() => broadcast());
  settingsStore.subscribe(() => {
    save(SETTINGS_KEY, settingsStore.get());
    broadcast();
  });
  channel.on(async (raw) => {
    const msg = raw as Msg;
    // 새 창이 열리면 전체를 한 번 보낸다
    if (msg.type === 'hello') broadcast(true);
    // 다른 리더에게 보낸 요청은 처리하지 않는다 (같은 요청이 두 번 실행되지 않게)
    if (msg.type === 'call' && (!msg.to || msg.to === leaderId)) {
      const fn = (api as unknown as Record<string, (...a: unknown[]) => unknown>)[msg.method];
      // 실패해도 꼭 답한다 (답이 없으면 그 창의 요청이 영원히 기다린다)
      try {
        const value = fn ? await fn(...msg.args) : undefined;
        channel.post({ type: 'result', id: msg.id, value } satisfies Msg);
      } catch (e) {
        channel.post({ type: 'result', id: msg.id, value: undefined, error: e instanceof Error ? e.message : String(e) } satisfies Msg);
      }
    }
  });
  backend.boot(hasKeepLogin());
} else {
  let callSeq = 1;
  const windowId = Math.random().toString(36).slice(2, 10);
  const waiting = new Map<string, (v: unknown) => void>();
  // 따를 리더: 웹 팝업이면 이 창을 연 리모컨 탭으로 정한다. 모르면(설치형 등) 처음 상태를 보낸 리더를 따른다
  let leader: string | undefined = (() => {
    try {
      return typeof window === 'undefined' ? undefined : (window.opener as { __toonaLeaderId?: string } | null)?.__toonaLeaderId;
    } catch {
      return undefined;
    }
  })();
  let heardAt = leader ? Date.now() : 0;
  channel.on((raw) => {
    const msg = raw as Msg;
    if ((msg.type === 'state' || msg.type === 'patch') && msg.from) {
      // 따르던 리더가 10초 넘게 조용하면(닫힘) 전체 상태를 보낸 새 리더로 바꾼다
      if (leader && msg.from !== leader && msg.type === 'state' && Date.now() - heardAt > 10_000) leader = undefined;
      leader ??= msg.from;
      if (msg.from !== leader) return;
      heardAt = Date.now();
    }
    if (msg.type === 'state') {
      dataStore.replace(msg.data);
      settingsStore.replace(msg.settings);
    }
    if (msg.type === 'patch') {
      dataStore.set(msg.data);
      if (msg.settings) settingsStore.replace(msg.settings);
    }
    // 다른 창의 결과는 무시 (id 앞머리가 이 창 것일 때만)
    if (msg.type === 'result' && waiting.has(msg.id)) {
      if (msg.error) console.warn(`리모컨 요청 실패: ${msg.error}`);
      waiting.get(msg.id)!(msg.value);
      waiting.delete(msg.id);
    }
  });
  api = new Proxy({} as Api, {
    get: (_t, method: string) =>
      (...args: unknown[]) => {
        const id = `${windowId}:${callSeq++}`;
        // onClick={api.method}처럼 쓰면 클릭 이벤트가 인자로 들어온다. 이벤트는 창 사이로 보낼 수 없어(복제 불가) 요청 전체가 실패하므로 뺀다
        const safe = args.map((a) => (isEventLike(a) ? undefined : a));
        channel.post({ type: 'call', id, method: method as BackendMethod, args: safe, to: leader } satisfies Msg);
        return new Promise((resolve) => waiting.set(id, resolve));
      },
  });
  channel.post({ type: 'hello' } satisfies Msg);
}

function isEventLike(a: unknown): boolean {
  if (!a || typeof a !== 'object') return false;
  return (typeof Event !== 'undefined' && a instanceof Event) || 'nativeEvent' in a;
}

function hasKeepLogin() {
  return safeGet(KEEP_LOGIN_KEY) === '1';
}

export { api };
