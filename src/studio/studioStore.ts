// 방송 스튜디오(목업) 상태: 장면·소스·송출 설정·송출 상태·오디오·AI 에이전트 대화.
// 실제 캡처·인코딩·송출은 다음 단계(OBS 엔진)에서 붙인다. 지금은 화면과 흐름을 확인하는 목업이다.
import { createStore } from '../state/store';

export type SourceKind =
  | 'game'
  | 'display'
  | 'window'
  | 'webcam'
  | 'image'
  | 'text'
  | 'toonAlert'
  | 'toonChat'
  | 'toonGoal'
  | 'toonCrew'
  | 'toonVote';

export interface StudioSource {
  id: string;
  kind: SourceKind;
  name: string;
  visible: boolean;
  locked: boolean;
  /** 화면 비율 좌표 (0~1) */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 위젯 설정(목업): 소스 종류별 값 */
  options?: Record<string, string | number | boolean>;
}

export interface Scene {
  id: string;
  name: string;
  /** 0번이 맨 위 레이어 */
  sources: StudioSource[];
}

export interface StreamSettings {
  method: 'account' | 'key';
  /** 계정 연결(목업): 연결된 채널 이름 */
  channel: string;
  key: string;
  server: string;
  resolution: '1920x1080' | '1280x720';
  fps: 30 | 60;
  bitrate: number;
  encoder: 'nvenc' | 'x264' | 'qsv' | 'amf';
  title: string;
  privacy: 'public' | 'unlisted' | 'private';
}

export type LiveState = { state: 'off' } | { state: 'starting' } | { state: 'live'; since: number } | { state: 'stopping' };

export interface AgentMessage {
  id: string;
  role: 'user' | 'agent';
  text: string;
  /** 실행 계획 카드: 승인 전 / 적용됨 / 취소됨 */
  plan?: { title: string; steps: string[]; status: 'pending' | 'applied' | 'canceled'; risk?: 'confirm' };
  /** 방송 전 점검 결과 */
  checks?: { id: string; label: string; ok: boolean; detail: string; fix?: string }[];
  /** 되돌리기 가능 */
  undoable?: boolean;
}

export interface StudioState {
  scenes: Scene[];
  activeSceneId: string;
  selectedSourceId: string | null;
  live: LiveState;
  stats: { fps: number; kbps: number; cpu: number; dropped: number };
  mixer: { mic: { volume: number; muted: boolean }; desktop: { volume: number; muted: boolean } };
  stream: StreamSettings;
  panel: 'sources' | 'agent';
  agent: AgentMessage[];
  agentBusy: boolean;
}

let seq = 1;
export const sid = (p = 's') => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

export const KIND_META: Record<SourceKind, { label: string; toonation?: boolean; defaultRect: [number, number, number, number] }> = {
  game: { label: '게임 캡처', defaultRect: [0, 0, 1, 1] },
  display: { label: '화면 캡처', defaultRect: [0, 0, 1, 1] },
  window: { label: '창 캡처', defaultRect: [0.1, 0.1, 0.8, 0.8] },
  webcam: { label: '웹캠', defaultRect: [0.74, 0.66, 0.24, 0.3] },
  image: { label: '이미지', defaultRect: [0.35, 0.35, 0.3, 0.3] },
  text: { label: '텍스트', defaultRect: [0.03, 0.88, 0.4, 0.08] },
  toonAlert: { label: '투네이션 알림창', toonation: true, defaultRect: [0.3, 0.05, 0.4, 0.3] },
  toonChat: { label: '투네이션 채팅', toonation: true, defaultRect: [0.02, 0.3, 0.24, 0.55] },
  toonGoal: { label: '투네이션 후원 목표', toonation: true, defaultRect: [0.02, 0.03, 0.3, 0.08] },
  toonCrew: { label: '투네이션 크루 순위', toonation: true, defaultRect: [0.76, 0.03, 0.22, 0.35] },
  toonVote: { label: '투네이션 투표', toonation: true, defaultRect: [0.74, 0.4, 0.24, 0.22] },
};

export const DEFAULT_OPTIONS: Partial<Record<SourceKind, Record<string, string | number | boolean>>> = {
  toonAlert: { duration: 5, effect: 'bounce', fontSize: 28, tts: true, minAmount: 1000 },
  toonChat: { theme: 'basic', fontSize: 20, lines: 12, hideBots: true },
  toonGoal: { title: '오늘의 후원 목표', target: 500000, current: 182000 },
  toonCrew: { rows: 5 },
  toonVote: { showPercent: true },
  text: { text: '오늘도 와 주셔서 감사합니다!' },
};

export function makeSource(kind: SourceKind, rect?: Partial<Pick<StudioSource, 'x' | 'y' | 'w' | 'h'>>): StudioSource {
  const [x, y, w, h] = KIND_META[kind].defaultRect;
  return { id: sid(), kind, name: KIND_META[kind].label, visible: true, locked: false, x, y, w, h, ...rect, options: DEFAULT_OPTIONS[kind] ? { ...DEFAULT_OPTIONS[kind] } : undefined };
}

const justChatting: Scene = {
  id: 'scene-talk',
  name: '토크 방송',
  sources: [makeSource('toonAlert'), makeSource('toonChat', { x: 0.73, y: 0.05, w: 0.25, h: 0.6 }), makeSource('webcam', { x: 0.2, y: 0.15, w: 0.5, h: 0.7 }), makeSource('display')],
};
const waiting: Scene = { id: 'scene-wait', name: '방송 대기 화면', sources: [makeSource('text', { x: 0.25, y: 0.45, w: 0.5, h: 0.1 }), makeSource('image', { x: 0, y: 0, w: 1, h: 1 })] };
waiting.sources[0].options = { text: '잠시 후 방송이 시작됩니다' };

export const studioStore = createStore<StudioState>({
  scenes: [justChatting, waiting],
  activeSceneId: justChatting.id,
  selectedSourceId: null,
  live: { state: 'off' },
  stats: { fps: 0, kbps: 0, cpu: 0, dropped: 0 },
  mixer: { mic: { volume: 80, muted: false }, desktop: { volume: 60, muted: false } },
  stream: {
    method: 'key',
    channel: '',
    key: '',
    server: 'rtmp://a.rtmp.youtube.com/live2',
    resolution: '1920x1080',
    fps: 60,
    bitrate: 9000,
    encoder: 'nvenc',
    title: '',
    privacy: 'public',
  },
  panel: 'sources',
  agent: [
    {
      id: 'hello',
      role: 'agent',
      text: '안녕하세요, 투네이션 방송 에이전트예요. 장면 만들기, 방송 전 점검, 알림·볼륨 제어를 말로 시켜 주세요. (목업: 아래 예시 명령에만 반응합니다)',
    },
  ],
  agentBusy: false,
});

// ------------------------------------------------------------------ 편의 함수

export const activeScene = (s = studioStore.get()) => s.scenes.find((x) => x.id === s.activeSceneId) ?? s.scenes[0];

export function updateScene(sceneId: string, fn: (scene: Scene) => Scene) {
  studioStore.set((s) => ({ scenes: s.scenes.map((x) => (x.id === sceneId ? fn(x) : x)) }));
}

export function updateSource(id: string, patch: Partial<StudioSource>) {
  const scene = activeScene();
  updateScene(scene.id, (sc) => ({ ...sc, sources: sc.sources.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
}

export function addSource(kind: SourceKind) {
  const src = makeSource(kind);
  updateScene(activeScene().id, (sc) => ({ ...sc, sources: [src, ...sc.sources] }));
  studioStore.set({ selectedSourceId: src.id });
}

export function removeSource(id: string) {
  updateScene(activeScene().id, (sc) => ({ ...sc, sources: sc.sources.filter((x) => x.id !== id) }));
  if (studioStore.get().selectedSourceId === id) studioStore.set({ selectedSourceId: null });
}

export function moveSource(id: string, dir: -1 | 1) {
  updateScene(activeScene().id, (sc) => {
    const i = sc.sources.findIndex((x) => x.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= sc.sources.length) return sc;
    const list = [...sc.sources];
    [list[i], list[j]] = [list[j], list[i]];
    return { ...sc, sources: list };
  });
}

export function addScene(name = `장면 ${studioStore.get().scenes.length + 1}`): Scene {
  const scene: Scene = { id: sid('scene'), name, sources: [] };
  studioStore.set((s) => ({ scenes: [...s.scenes, scene], activeSceneId: scene.id, selectedSourceId: null }));
  return scene;
}

export const streamReady = (s = studioStore.get().stream) => (s.method === 'account' ? !!s.channel : s.key.trim().length >= 8);
