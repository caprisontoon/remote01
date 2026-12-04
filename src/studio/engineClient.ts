// 스튜디오 ↔ 송출 엔진(설치형 메인 프로세스) 연결.
// 설치형이면 [방송 시작]이 실제로 유튜브에 송출하고, 웹(엔진 없음)에서는 예전처럼 흉내만 낸다.
import { desktop, type ProgramScene, type StreamCapabilities } from '../platform';
import { createStore } from '../state/store';
import { activeScene, studioStore } from './studioStore';

export const engine = desktop?.stream;

/** 이 PC에서 송출할 수 있는지·자동 인코더·화면 목록 (스튜디오를 열 때 한 번 확인) */
export const capsStore = createStore<{ caps: StreamCapabilities | null; loading: boolean }>({ caps: null, loading: !!engine });

const sceneOf = (): ProgramScene => {
  const s = studioStore.get();
  return { sources: activeScene(s).sources, mixer: s.mixer, screenId: capsStore.get().caps?.screens[0]?.id ?? null };
};

let started = false;
/** 스튜디오 창이 열릴 때 한 번: 엔진 상태·진행 상황·소리 크기를 받는다 */
export function initEngine() {
  if (!engine || started) return;
  started = true;
  void engine.capabilities().then((caps) => {
    capsStore.set({ caps, loading: false });
    // 1단계 송출은 30fps까지: 예전 설정(60fps·NVENC 기본값)을 이 PC에 맞게 바꾼다
    const st = studioStore.get().stream;
    const patch: Partial<typeof st> = {};
    if (st.fps > caps.maxFps) patch.fps = caps.maxFps as 30;
    if (st.encoder === 'nvenc' && caps.autoEncoder !== 'NVIDIA NVENC') patch.encoder = 'auto';
    if (caps.keySaved && !st.keySaved) patch.keySaved = true;
    if (!caps.keySaved && st.keySaved) patch.keySaved = false;
    if (Object.keys(patch).length) studioStore.set({ stream: { ...st, ...patch } });
  });
  engine.onState((s) => {
    const live = studioStore.get().live;
    if (s.state === 'live' && live.state !== 'live') studioStore.set({ live: { state: 'live', since: Date.now() }, engineError: null });
    if (s.state === 'starting') studioStore.set({ live: { state: 'starting' } });
    if (s.state === 'stopping') studioStore.set({ live: { state: 'stopping' } });
    if (s.state === 'off') studioStore.set({ live: { state: 'off' }, stats: { fps: 0, kbps: 0, cpu: 0, dropped: 0 }, levels: null, ...(s.error ? { engineError: s.error } : {}) });
    if (s.encoder) studioStore.set((x) => ({ stats: { ...x.stats, encoder: s.encoder } }));
  });
  engine.onStats((x) => {
    studioStore.set((s) => ({ stats: { fps: x.fps, kbps: x.kbps, cpu: 0, dropped: x.dropped, encoder: s.stats.encoder, speed: x.speed } }));
    // 끊긴 프레임이 늘면 에이전트가 먼저 알린다 (방송당 한 번)
    const s = studioStore.get();
    if (x.dropped >= 60 && !noticed && !s.notice) {
      noticed = true;
      studioStore.set({ notice: { id: `n${Date.now()}`, title: '끊긴 프레임이 늘고 있어요', text: `지금까지 ${x.dropped}프레임이 끊겼어요. 비트레이트를 낮추는 계획을 만들어 둘까요?` } });
    }
  });
  engine.onLevels((l) => studioStore.set({ levels: l }));
  // 방송 중 장면·소스·오디오가 바뀌면 방송 화면에 바로 반영
  let last = '';
  studioStore.subscribe(() => {
    const st = studioStore.get().live.state;
    if (st !== 'live' && st !== 'starting') return;
    const scene = sceneOf();
    const key = JSON.stringify(scene);
    if (key === last) return;
    last = key;
    engine.scene(scene);
  });
}
let noticed = false;

export async function startEngineStream(): Promise<boolean> {
  if (!engine) return false;
  const st = studioStore.get().stream;
  const [w, h] = st.resolution.split('x').map(Number);
  noticed = false;
  studioStore.set({ live: { state: 'starting' }, engineError: null });
  const r = await engine.start({ server: st.server, key: st.key || undefined, width: w, height: h, fps: st.fps, bitrate: st.bitrate, encoder: st.encoder, scene: sceneOf() });
  if (!r.ok) studioStore.set({ live: { state: 'off' }, engineError: r.error });
  return r.ok;
}

export function stopEngineStream() {
  engine?.stop();
}
