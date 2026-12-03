// 방송 에이전트 (목업): 정해진 명령만 알아듣고, 실행 계획 카드 → 승인 → 적용 → 되돌리기 흐름을 보여 준다.
// 다음 단계에서 이 자리를 실제 AI(도구 호출)로 바꾼다. 도구 목록 = 아래 실행 함수들 + 리모컨 동작.
import { api, dataStore } from '../state/app';
import { activeScene, addScene, makeSource, sid, streamReady, studioStore, type AgentMessage, type Scene, type StudioState } from './studioStore';

/** 적용 전 상태 (되돌리기용) */
const undoStack = new Map<string, Pick<StudioState, 'scenes' | 'activeSceneId' | 'mixer' | 'stream'> & { pausedAlert?: boolean }>();
/** 승인 대기 중인 계획의 실행 함수 */
const pending = new Map<string, () => void>();

const push = (m: Omit<AgentMessage, 'id'>) => {
  const id = sid('m');
  studioStore.set((s) => ({ agent: [...s.agent, { ...m, id }] }));
  return id;
};
const patchMsg = (id: string, patch: Partial<AgentMessage>) =>
  studioStore.set((s) => ({ agent: s.agent.map((m) => (m.id === id ? { ...m, ...patch, plan: patch.plan ?? m.plan } : m)) }));

function snapshot(id: string) {
  const s = studioStore.get();
  undoStack.set(id, { scenes: structuredClone(s.scenes), activeSceneId: s.activeSceneId, mixer: { ...s.mixer }, stream: { ...s.stream }, pausedAlert: dataStore.get().paused.alert });
}

export const EXAMPLES = ['롤 방송 장면 만들어 줘', '방송 전 점검해 줘', '알림 5분만 멈춰', '마이크 꺼 줘', '대기 화면으로 바꿔 줘', '방송 시작해 줘'];

export function runAgent(text: string) {
  const t = text.trim();
  if (!t) return;
  push({ role: 'user', text: t });
  studioStore.set({ agentBusy: true });
  // AI 응답 지연 흉내
  setTimeout(() => {
    studioStore.set({ agentBusy: false });
    respond(t);
  }, 700);
}

function respond(t: string) {
  if (/(롤|리그|게임).*(장면|화면|세팅)|장면.*(만들|구성)/.test(t)) return planGameScene();
  if (/점검|체크|확인해/.test(t)) return runChecks();
  if (/알림.*(멈|정지|일시|꺼)/.test(t)) return pauseAlerts(/(\d+)\s*분/.exec(t)?.[1]);
  if (/마이크.*(꺼|음소거|뮤트)/.test(t)) return setMic(true);
  if (/마이크.*(켜|풀)/.test(t)) return setMic(false);
  if (/방송\s*시작/.test(t)) return planStartStream();
  const m = /(.+?)\s*(장면|화면)으로/.exec(t);
  if (m) return switchScene(m[1]);
  push({ role: 'agent', text: `목업이라 아직 이 명령은 처리하지 못해요. 이런 명령을 해 보세요: ${EXAMPLES.join(' · ')}` });
}

// ------------------------------------------------------------------ 계획 카드

function proposePlan(text: string, title: string, steps: string[], run: () => void, risk?: 'confirm') {
  const id = push({ role: 'agent', text, plan: { title, steps, status: 'pending', risk } });
  pending.set(id, () => {
    snapshot(id);
    run();
  });
}

export function applyPlan(id: string) {
  const run = pending.get(id);
  if (!run) return;
  pending.delete(id);
  run();
  const m = studioStore.get().agent.find((x) => x.id === id);
  if (m?.plan) patchMsg(id, { plan: { ...m.plan, status: 'applied' }, undoable: true });
}

export function cancelPlan(id: string) {
  pending.delete(id);
  const m = studioStore.get().agent.find((x) => x.id === id);
  if (m?.plan) patchMsg(id, { plan: { ...m.plan, status: 'canceled' } });
}

export function undo(id: string) {
  const snap = undoStack.get(id);
  if (!snap) return;
  undoStack.delete(id);
  const { pausedAlert, ...rest } = snap;
  studioStore.set({ ...rest, selectedSourceId: null });
  if (pausedAlert !== undefined && dataStore.get().paused.alert !== pausedAlert) api.togglePause('alert');
  patchMsg(id, { undoable: false });
  push({ role: 'agent', text: '되돌렸어요.' });
}

// ------------------------------------------------------------------ 명령

function planGameScene() {
  proposePlan(
    '롤 방송용 장면을 이렇게 만들까요? 기존 장면은 그대로 두고 새 장면을 추가해요.',
    '새 장면 「롤 게임」',
    ['게임 캡처: 화면 전체 (League of Legends 창)', '웹캠: 오른쪽 아래 (미니맵을 가리지 않게)', '투네이션 알림창: 위쪽 가운데', '투네이션 채팅: 왼쪽 (투명 배경, 글자 18)', '투네이션 후원 목표: 왼쪽 위', '브라우저 소스 60fps, 위젯 URL 자동 연결'],
    () => {
      const scene: Scene = addScene('롤 게임');
      const sources = [
        makeSource('toonAlert', { x: 0.3, y: 0.04, w: 0.4, h: 0.26 }),
        makeSource('toonGoal', { x: 0.02, y: 0.03, w: 0.26, h: 0.07 }),
        makeSource('toonChat', { x: 0.01, y: 0.32, w: 0.2, h: 0.45 }),
        makeSource('webcam', { x: 0.78, y: 0.52, w: 0.2, h: 0.24 }),
        makeSource('game'),
      ];
      sources[2].options = { ...sources[2].options, fontSize: 18 };
      studioStore.set((s) => ({ scenes: s.scenes.map((x) => (x.id === scene.id ? { ...x, sources } : x)) }));
    },
  );
}

function planStartStream() {
  if (!streamReady()) {
    push({ role: 'agent', text: '유튜브 송출 설정(스트림 키 또는 계정 연결)이 아직 없어요. 상단의 [송출 설정]에서 먼저 설정해 주세요.' });
    return;
  }
  proposePlan('방송을 시작할까요? 방송 시작은 되돌릴 수 없어서 확인을 받아요.', '유튜브 방송 시작', [`장면: ${activeScene().name}`, `해상도 ${studioStore.get().stream.resolution} ${studioStore.get().stream.fps}fps, ${studioStore.get().stream.bitrate.toLocaleString()}kbps`], () => startStream(), 'confirm');
}

function pauseAlerts(min?: string) {
  const minutes = Number(min ?? 5);
  if (dataStore.get().paused.alert) return push({ role: 'agent', text: '알림은 이미 일시정지 상태예요.' });
  const id = push({ role: 'agent', text: `알림을 ${minutes}분 동안 일시정지했어요. ${minutes}분 뒤 자동으로 다시 켜요.` });
  snapshot(id);
  api.togglePause('alert');
  patchMsg(id, { undoable: true });
  setTimeout(() => {
    if (dataStore.get().paused.alert) {
      api.togglePause('alert');
      push({ role: 'agent', text: '알림 일시정지가 끝나 다시 켰어요.' });
    }
  }, minutes * 60_000);
}

function setMic(muted: boolean) {
  const id = push({ role: 'agent', text: muted ? '마이크를 껐어요. 방송에 목소리가 나가지 않아요.' : '마이크를 켰어요.' });
  snapshot(id);
  studioStore.set((s) => ({ mixer: { ...s.mixer, mic: { ...s.mixer.mic, muted } } }));
  patchMsg(id, { undoable: true });
}

function switchScene(name: string) {
  const scenes = studioStore.get().scenes;
  const hit = scenes.find((s) => s.name.includes(name.replace(/\s/g, '')) || name.includes(s.name.replace(/\s/g, '')) || s.name.replace(/\s/g, '').includes(name.replace(/\s/g, '')));
  if (!hit) return push({ role: 'agent', text: `「${name}」 장면을 찾지 못했어요. 있는 장면: ${scenes.map((s) => s.name).join(', ')}` });
  const id = push({ role: 'agent', text: `「${hit.name}」 장면으로 바꿨어요.` });
  snapshot(id);
  studioStore.set({ activeSceneId: hit.id, selectedSourceId: null });
  patchMsg(id, { undoable: true });
}

// ------------------------------------------------------------------ 방송 전 점검

export function runChecks() {
  const s = studioStore.get();
  const scene = activeScene(s);
  const d = dataStore.get();
  const alert = scene.sources.find((x) => x.kind === 'toonAlert');
  const checks = [
    { id: 'stream', label: '유튜브 송출 설정', ok: streamReady(s.stream), detail: streamReady(s.stream) ? (s.stream.method === 'account' ? `계정 연결됨 (${s.stream.channel})` : '스트림 키 입력됨') : '스트림 키 또는 계정 연결이 없어요', fix: 'openStream' },
    { id: 'mic', label: '마이크', ok: !s.mixer.mic.muted && s.mixer.mic.volume > 20, detail: s.mixer.mic.muted ? '마이크가 꺼져 있어요' : `볼륨 ${s.mixer.mic.volume}%`, fix: 'mic' },
    { id: 'alertSource', label: '투네이션 알림창', ok: !!alert?.visible, detail: alert ? (alert.visible ? `「${scene.name}」에 있음` : '숨겨져 있어요') : `「${scene.name}」에 알림창이 없어요`, fix: 'alertSource' },
    { id: 'alertPause', label: '알림 일시정지', ok: !d.paused.alert, detail: d.paused.alert ? '알림이 일시정지된 채예요' : '정상', fix: 'alertPause' },
    { id: 'usage', label: '후원 받기', ok: d.usageMaster, detail: d.usageMaster ? '켜져 있어요' : '후원 사용이 전체 꺼져 있어요', fix: 'usage' },
    {
      id: 'bitrate',
      label: '비트레이트',
      ok: !(s.stream.resolution === '1920x1080' && s.stream.fps === 60 && s.stream.bitrate < 6000),
      detail: `${s.stream.resolution} ${s.stream.fps}fps · ${s.stream.bitrate.toLocaleString()}kbps${s.stream.resolution === '1920x1080' && s.stream.fps === 60 && s.stream.bitrate < 6000 ? ' — 1080p60에는 낮아요 (권장 9,000)' : ''}`,
      fix: 'bitrate',
    },
  ];
  const bad = checks.filter((c) => !c.ok).length;
  push({ role: 'agent', text: bad ? `방송 전 점검 결과, ${bad}개 항목을 확인해 주세요.` : '방송 전 점검 완료! 모두 정상이에요.', checks });
  studioStore.set({ panel: 'agent' });
}

/** 점검 항목 [고치기] */
export function fixCheck(fix: string, openStream: () => void) {
  const s = studioStore.get();
  if (fix === 'openStream') return openStream();
  if (fix === 'mic') studioStore.set({ mixer: { ...s.mixer, mic: { volume: Math.max(60, s.mixer.mic.volume), muted: false } } });
  if (fix === 'alertSource') {
    const scene = activeScene(s);
    const alert = scene.sources.find((x) => x.kind === 'toonAlert');
    studioStore.set({
      scenes: s.scenes.map((x) => (x.id !== scene.id ? x : { ...x, sources: alert ? x.sources.map((y) => (y.id === alert.id ? { ...y, visible: true } : y)) : [makeSource('toonAlert'), ...x.sources] })),
    });
  }
  if (fix === 'alertPause' && dataStore.get().paused.alert) api.togglePause('alert');
  if (fix === 'usage') api.setUsageMaster(true);
  if (fix === 'bitrate') studioStore.set({ stream: { ...s.stream, bitrate: 9000 } });
  setTimeout(runChecks, 300);
}

// ------------------------------------------------------------------ 송출 (목업)

let statsTimer: ReturnType<typeof setInterval> | undefined;

export function startStream() {
  if (!streamReady()) return false;
  studioStore.set({ live: { state: 'starting' } });
  setTimeout(() => {
    studioStore.set({ live: { state: 'live', since: Date.now() } });
    clearInterval(statsTimer);
    statsTimer = setInterval(() => {
      const st = studioStore.get();
      const target = st.stream.bitrate;
      studioStore.set({ stats: { fps: st.stream.fps - (Math.random() < 0.1 ? 1 : 0), kbps: Math.round(target * (0.94 + Math.random() * 0.08)), cpu: Math.round(18 + Math.random() * 9), dropped: st.stats.dropped + (Math.random() < 0.03 ? 1 : 0) } });
    }, 1000);
  }, 1500);
  return true;
}

export function stopStream() {
  studioStore.set({ live: { state: 'stopping' } });
  setTimeout(() => {
    clearInterval(statsTimer);
    studioStore.set({ live: { state: 'off' }, stats: { fps: 0, kbps: 0, cpu: 0, dropped: 0 } });
  }, 900);
}
