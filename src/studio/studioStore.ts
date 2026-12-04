// 방송 스튜디오(목업) 상태: 장면·소스·송출 설정·송출 상태·오디오·AI 에이전트 대화.
// 실제 캡처·인코딩·송출은 다음 단계(OBS 엔진)에서 붙인다. 지금은 화면과 흐름을 확인하는 목업이다.
// 디자인: docs/studio/방송스튜디오-디자인-20261203-1530.md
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
  /** auto = 이 PC에서 되는 하드웨어 인코더를 자동으로 (인텔 QuickSync → NVIDIA → AMD → 소프트웨어) */
  encoder: 'auto' | 'nvenc' | 'x264' | 'qsv' | 'amf';
  /** 설치형: 스트림 키가 이 PC에 암호화 저장돼 있음 (키 자체는 화면 상태에 두지 않는다) */
  keySaved?: boolean;
  title: string;
  privacy: 'public' | 'unlisted' | 'private';
}

export type LiveState = { state: 'off' } | { state: 'starting' } | { state: 'live'; since: number } | { state: 'stopping' };

/** 계획 카드의 할 일 한 줄 */
export interface PlanItem {
  /** 아이콘: 소스 종류 또는 설정 종류 */
  icon: SourceKind | 'scene' | 'stream' | 'mic' | 'bell' | 'heart' | 'gauge' | 'sparkle';
  name: string;
  desc?: string;
  op: '추가' | '변경' | '삭제';
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'agent';
  text: string;
  /** 실행 계획 카드: 승인 대기 / 적용됨 / 취소됨 / 되돌림 */
  plan?: {
    title: string;
    items: PlanItem[];
    status: 'pending' | 'applied' | 'canceled' | 'undone';
    /** 위험한 일(방송 시작 등): 빨강 카드 + [확인하고 실행] */
    risk?: 'confirm';
    /** 처리 뒤 한 줄 요약 (적용됨 · …) */
    summary?: string;
    /** 요약 아래 작은 글 (소스 5개 추가 · 방금) */
    sub?: string;
    /** 대기 중일 때 장면 줄에 보여 줄 예정 장면 이름 */
    sceneName?: string;
  };
  /** 방송 전 점검 결과 */
  checks?: { id: string; label: string; ok: boolean; detail: string; fix?: string }[];
  /** 계획 없이 바로 한 일: 되돌리기 가능 */
  undoable?: boolean;
}

export interface AudioChannel {
  id: string;
  name: string;
  device: string;
  kind: 'mic' | 'desktop' | 'game' | 'alert';
  volume: number;
  muted: boolean;
}

/** 에이전트가 방금 바꾼 것: 미리보기 점선 · 소스 [새로] · 장면 [방금 추가] */
export interface AgentHighlight {
  sceneId: string;
  sourceIds: string[];
  newScene: boolean;
  until: number;
}

/** 방송 중 에이전트가 먼저 거는 알림 */
export interface AgentNotice {
  id: string;
  title: string;
  text: string;
}

export interface StudioState {
  scenes: Scene[];
  activeSceneId: string;
  selectedSourceId: string | null;
  /** 오른쪽 패널 [소스] 탭: 목록 / 선택한 소스 설정(드릴인) */
  sourceView: 'list' | 'settings';
  /** 소스 추가 메뉴 열림 */
  addMenuOpen: boolean;
  live: LiveState;
  /** 송출 상태 수치. encoder·speed는 실제 송출(설치형)일 때 */
  stats: { fps: number; kbps: number; cpu: number; dropped: number; encoder?: string; speed?: number };
  /** 실제 송출 오류 (상단에 안내) */
  engineError: string | null;
  /** 실제 송출 중 채널별 소리 크기 0~1 (오디오 미터) */
  levels: Record<string, number> | null;
  mixer: AudioChannel[];
  stream: StreamSettings;
  panel: 'sources' | 'agent';
  agent: AgentMessage[];
  agentBusy: boolean;
  /** 에이전트 입력칸에 포커스 요청 (늘어날 때마다 포커스) */
  agentFocus: number;
  highlight: AgentHighlight | null;
  notice: AgentNotice | null;
  /** 방송 전 점검을 한 번이라도 했는지: 그 뒤로 [방송 전 점검] 버튼에 지금 경고 수 배지 */
  checksRun: boolean;
}

let seq = 1;
export const sid = (p = 's') => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

export const KIND_META: Record<SourceKind, { label: string; short: string; desc: string; toonation?: boolean; defaultRect: [number, number, number, number] }> = {
  game: { label: '게임 캡처', short: '게임 캡처', desc: 'League of Legends', defaultRect: [0, 0, 1, 1] },
  display: { label: '화면 캡처', short: '화면 캡처', desc: '모니터 1 · 2560×1440', defaultRect: [0, 0, 1, 1] },
  window: { label: '창 캡처', short: '창 캡처', desc: 'Chrome', defaultRect: [0.1, 0.1, 0.8, 0.8] },
  webcam: { label: '웹캠', short: '웹캠', desc: 'HD Webcam C920', defaultRect: [0.74, 0.66, 0.24, 0.3] },
  image: { label: '이미지', short: '이미지', desc: '대기화면.png', defaultRect: [0.35, 0.35, 0.3, 0.3] },
  text: { label: '텍스트', short: '텍스트', desc: '텍스트', defaultRect: [0.03, 0.88, 0.4, 0.08] },
  toonAlert: { label: '투네이션 알림창', short: '알림창', desc: '후원 알림', toonation: true, defaultRect: [0.3, 0.05, 0.4, 0.3] },
  toonChat: { label: '투네이션 채팅', short: '채팅', desc: '실시간 채팅', toonation: true, defaultRect: [0.02, 0.3, 0.24, 0.55] },
  toonGoal: { label: '투네이션 후원 목표', short: '후원 목표', desc: '진행 막대', toonation: true, defaultRect: [0.02, 0.03, 0.22, 0.08] },
  toonCrew: { label: '투네이션 크루 순위', short: '크루 순위', desc: '크루 후원 순위', toonation: true, defaultRect: [0.76, 0.03, 0.22, 0.35] },
  toonVote: { label: '투네이션 투표', short: '투표', desc: '시청자 투표', toonation: true, defaultRect: [0.74, 0.4, 0.24, 0.22] },
};

export const TOON_KINDS: SourceKind[] = ['toonAlert', 'toonChat', 'toonGoal', 'toonCrew', 'toonVote'];
export const MEDIA_KINDS: SourceKind[] = ['game', 'display', 'window', 'webcam', 'image', 'text'];

/** 소스 행 설명줄: 위젯은 "위젯 · 자동 연결", 캡처는 장치·창 이름 */
export const sourceDesc = (s: StudioSource) => (KIND_META[s.kind].toonation ? '위젯 · 자동 연결' : s.kind === 'text' ? `텍스트${s.visible ? '' : ' · 숨김'}` : KIND_META[s.kind].desc);

export const DEFAULT_OPTIONS: Partial<Record<SourceKind, Record<string, string | number | boolean>>> = {
  toonAlert: { duration: 5, effect: 'bounce', fontSize: 28, tts: true, minAmount: 1000, sound: '기본 알림음', soundVolume: 70 },
  toonChat: { theme: 'basic', fontSize: 20, lines: 12, hideBots: true },
  toonGoal: { title: '오늘의 후원 목표', target: 500000, current: 190000 },
  toonCrew: { rows: 5 },
  toonVote: { showPercent: true },
  text: { text: '오늘도 와 주셔서 감사합니다!' },
};

export function makeSource(kind: SourceKind, rect?: Partial<Pick<StudioSource, 'x' | 'y' | 'w' | 'h'>>): StudioSource {
  const [x, y, w, h] = KIND_META[kind].defaultRect;
  return { id: sid(), kind, name: KIND_META[kind].label, visible: true, locked: false, x, y, w, h, ...rect, options: DEFAULT_OPTIONS[kind] ? { ...DEFAULT_OPTIONS[kind] } : undefined };
}

const notice = makeSource('text', { x: 0.03, y: 0.88, w: 0.4, h: 0.07 });
notice.name = '방송 공지 텍스트';
notice.visible = false;
notice.options = { text: '오늘은 9시까지 방송해요' };
const screen = makeSource('display');
screen.locked = true;
const talk: Scene = {
  id: 'scene-talk',
  name: '토크 방송',
  sources: [makeSource('toonAlert', { x: 0.31, y: 0.06, w: 0.4, h: 0.3 }), makeSource('toonChat', { x: 0.7, y: 0.2, w: 0.26, h: 0.64 }), notice, makeSource('webcam', { x: 0.06, y: 0.2, w: 0.58, h: 0.64 }), screen],
};
const waiting: Scene = { id: 'scene-wait', name: '방송 대기 화면', sources: [makeSource('text', { x: 0.25, y: 0.45, w: 0.5, h: 0.1 }), makeSource('image', { x: 0, y: 0, w: 1, h: 1 })] };
waiting.sources[0].options = { text: '잠시 후 방송이 시작됩니다' };

/**
 * 스튜디오 창은 닫았다 다시 열 수 있어서 장면·소스·오디오·송출 설정을 이 PC(localStorage)에 남긴다.
 * 스트림 키는 남기지 않는다 (목업 단계: 실제 구현에서 OS 보안 저장소에 넣는다).
 */
const SAVE_KEY = 'toona.studio';
type Saved = Pick<StudioState, 'scenes' | 'activeSceneId' | 'mixer' | 'stream'>;
function loadSaved(): Partial<Saved> {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(SAVE_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<Saved>) : {};
    return Array.isArray(v.scenes) && v.scenes.length && Array.isArray(v.mixer) ? v : {};
  } catch {
    return {};
  }
}
const saved = loadSaved();

export const studioStore = createStore<StudioState>({
  scenes: saved.scenes ?? [talk, waiting],
  activeSceneId: saved.scenes?.some((x) => x.id === saved.activeSceneId) ? saved.activeSceneId! : (saved.scenes?.[0].id ?? talk.id),
  selectedSourceId: null,
  sourceView: 'list',
  addMenuOpen: false,
  live: { state: 'off' },
  stats: { fps: 0, kbps: 0, cpu: 0, dropped: 0 },
  mixer: saved.mixer ?? [
    { id: 'mic', name: '마이크', device: 'USB 마이크 (Yeti)', kind: 'mic', volume: 80, muted: false },
    { id: 'desktop', name: '데스크톱 소리', device: '스피커 (Realtek)', kind: 'desktop', volume: 64, muted: false },
  ],
  stream: {
    method: 'key',
    channel: '',
    server: 'rtmp://a.rtmp.youtube.com/live2',
    // 노트북 기준 기본값: 720p 30fps (유튜브 권장 1,500~4,000kbps), 인코더 자동
    resolution: '1280x720',
    fps: 30,
    bitrate: 4000,
    encoder: 'auto',
    title: '',
    privacy: 'public',
    ...saved.stream,
    key: '',
  },
  panel: 'sources',
  agent: [
    {
      id: 'hello',
      role: 'agent',
      text: '안녕하세요, 투네이션 방송 에이전트예요. 장면 만들기, 방송 전 점검, 알림·소리 제어를 말로 시켜 주세요. 무엇을 바꿀지 먼저 보여 드리고, 승인해야 적용해요.',
    },
  ],
  agentBusy: false,
  agentFocus: 0,
  highlight: null,
  notice: null,
  checksRun: false,
  engineError: null,
  levels: null,
});

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let lastSaved: Saved | null = null;
studioStore.subscribe(() => {
  const s = studioStore.get();
  if (lastSaved && lastSaved.scenes === s.scenes && lastSaved.activeSceneId === s.activeSceneId && lastSaved.mixer === s.mixer && lastSaved.stream === s.stream) return;
  lastSaved = { scenes: s.scenes, activeSceneId: s.activeSceneId, mixer: s.mixer, stream: s.stream };
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ ...lastSaved, stream: { ...lastSaved!.stream, key: '' } }));
    } catch {
      /* 저장 실패는 무시 */
    }
  }, 400);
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

/** 소스를 지금 장면 맨 위에 추가하고 선택한다 (설정 화면은 열지 않는다) */
export function addSource(kind: SourceKind) {
  const src = makeSource(kind);
  updateScene(activeScene().id, (sc) => ({ ...sc, sources: [src, ...sc.sources] }));
  studioStore.set({ selectedSourceId: src.id, sourceView: 'list' });
  return src;
}

export function removeSource(id: string) {
  updateScene(activeScene().id, (sc) => ({ ...sc, sources: sc.sources.filter((x) => x.id !== id) }));
  if (studioStore.get().selectedSourceId === id) studioStore.set({ selectedSourceId: null, sourceView: 'list' });
}

const move = <T,>(list: T[], from: number, to: number) => {
  const next = [...list];
  const [it] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, it);
  return next;
};

export function moveSource(id: string, dir: -1 | 1) {
  updateScene(activeScene().id, (sc) => {
    const i = sc.sources.findIndex((x) => x.id === id);
    if (i < 0 || i + dir < 0 || i + dir >= sc.sources.length) return sc;
    return { ...sc, sources: move(sc.sources, i, i + dir) };
  });
}

/** 끌어서 순서 바꾸기: from 자리의 소스를 to 자리(놓인 줄 앞)로 */
export function reorderSource(from: number, to: number) {
  updateScene(activeScene().id, (sc) => ({ ...sc, sources: move(sc.sources, from, to > from ? to - 1 : to) }));
}

export function reorderScene(from: number, to: number) {
  studioStore.set((s) => ({ scenes: move(s.scenes, from, to > from ? to - 1 : to) }));
}

export function addScene(name?: string): Scene {
  const s = studioStore.get();
  let n = 1;
  while (!name && s.scenes.some((x) => x.name === `새 장면 ${n}`)) n++;
  const scene: Scene = { id: sid('scene'), name: name ?? `새 장면 ${n}`, sources: [] };
  studioStore.set((st) => ({ scenes: [...st.scenes, scene], activeSceneId: scene.id, selectedSourceId: null, sourceView: 'list' }));
  return scene;
}

export function renameScene(id: string, name: string) {
  if (name.trim()) updateScene(id, (sc) => ({ ...sc, name: name.trim() }));
}

export function duplicateScene(id: string) {
  const s = studioStore.get();
  const i = s.scenes.findIndex((x) => x.id === id);
  if (i < 0) return;
  const src = s.scenes[i];
  const copy: Scene = { id: sid('scene'), name: `${src.name} 복사본`, sources: src.sources.map((x) => ({ ...x, id: sid(), options: x.options && { ...x.options } })) };
  const scenes = [...s.scenes];
  scenes.splice(i + 1, 0, copy);
  studioStore.set({ scenes });
}

export function deleteScene(id: string) {
  const s = studioStore.get();
  if (s.scenes.length <= 1) return;
  const scenes = s.scenes.filter((x) => x.id !== id);
  studioStore.set({ scenes, ...(s.activeSceneId === id ? { activeSceneId: scenes[0].id, selectedSourceId: null, sourceView: 'list' as const } : {}) });
}

export function selectScene(id: string) {
  studioStore.set((s) => ({ activeSceneId: id, selectedSourceId: null, sourceView: 'list', highlight: s.highlight?.sceneId === id ? s.highlight : null }));
}

export function updateChannel(id: string, patch: Partial<AudioChannel>) {
  studioStore.set((s) => ({ mixer: s.mixer.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
}

const EXTRA_CHANNELS: Omit<AudioChannel, 'id'>[] = [
  { name: '게임 소리', device: 'League of Legends', kind: 'game', volume: 50, muted: false },
  { name: '알림 소리', device: '투네이션 위젯', kind: 'alert', volume: 70, muted: false },
];
/** [+ 채널] (목업): 게임 소리 → 알림 소리 순서로 하나씩 */
export function addChannel() {
  const s = studioStore.get();
  const next = EXTRA_CHANNELS.find((c) => !s.mixer.some((m) => m.kind === c.kind));
  if (next) studioStore.set({ mixer: [...s.mixer, { ...next, id: sid('ch') }] });
  return !!next;
}
export const canAddChannel = (s: StudioState) => EXTRA_CHANNELS.some((c) => !s.mixer.some((m) => m.kind === c.kind));

export const micChannel = (s = studioStore.get()) => s.mixer.find((c) => c.kind === 'mic') ?? s.mixer[0];

export const streamReady = (s = studioStore.get().stream) => (s.method === 'account' ? !!s.channel : s.key.trim().length >= 8 || !!s.keySaved);

/** 유튜브 권장 비트레이트 범위 (kbps) */
export function bitrateRange(s: Pick<StreamSettings, 'resolution' | 'fps'>): [number, number] {
  if (s.resolution === '1920x1080') return s.fps === 60 ? [4500, 9000] : [3000, 6000];
  return s.fps === 60 ? [2250, 6000] : [1500, 4000];
}
export const resLabel = (s: Pick<StreamSettings, 'resolution'>) => (s.resolution === '1920x1080' ? '1080p' : '720p');

/** 에이전트가 바꾼 소스 표시: 8초 뒤 자동으로 사라진다 */
let hlTimer: ReturnType<typeof setTimeout> | undefined;
export function setHighlight(h: Omit<AgentHighlight, 'until'> | null) {
  clearTimeout(hlTimer);
  if (!h) return studioStore.set({ highlight: null });
  studioStore.set({ highlight: { ...h, until: Date.now() + 8000 } });
  hlTimer = setTimeout(() => studioStore.set({ highlight: null }), 8000);
}
