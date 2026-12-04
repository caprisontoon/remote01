// 설치형(Electron) 리모컨에서만 있는 기능의 브리지. 웹 리모컨에서는 window.toona가 없다.
import type { Donation, Shortcut, WidgetId } from './types';
import type { LiveStatus } from './api/toonation';
import type { EncoderChoice, EngineStats } from './studio/engineArgs';
import type { AudioChannel, StudioSource } from './studio/studioStore';
import type { HttpResult, LoginResult, ServerCall, ServerCommand, ServerEvent, ServerFetch, ServerInfo } from './api/toonaServer';

export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'latest'; checkedAt: number }
  | { state: 'checkFailed'; message: string }
  | { state: 'available'; version: string }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'downloaded'; version: string }
  | { state: 'error'; message: string };

export interface DetachOptions {
  screenX: number;
  screenY: number;
  width: number;
  height: number;
  title: string;
}

export interface DragPoint {
  id: WidgetId;
  clientX: number;
  clientY: number;
}

export interface StreamCapabilities {
  available: boolean;
  reason?: string;
  /** 자동으로 고른 인코더 이름 (예: Intel QuickSync) */
  autoEncoder: string | null;
  maxFps: number;
  keySaved: boolean;
  screens: { id: string; name: string }[];
}
export interface StreamStartOptions {
  server: string;
  key?: string;
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  encoder: EncoderChoice;
  scene: ProgramScene;
}
export type EngineState = { state: 'off' | 'starting' | 'live' | 'stopping'; encoder?: string; error?: string };
/** 방송 화면 창이 그릴 장면 (스튜디오 → 메인 → 방송 화면 창) */
export interface ProgramScene {
  sources: StudioSource[];
  mixer: AudioChannel[];
  /** 화면 캡처에 쓸 화면 id (desktopCapturer) */
  screenId: string | null;
}

/** 방송 스튜디오 송출 상태 (창 사이에 공유) */
export type StudioLive = { state: 'off' | 'starting' | 'live' | 'stopping'; since?: number };

export interface DesktopBridge {
  platform: string;
  window: {
    minimize(): void;
    toggleMaximize(): void;
    close(): void;
    setPinned(on: boolean): void;
  };
  widgets: {
    /** 위젯을 독립창으로 분리 (p19 드레그 아웃) */
    detach(id: WidgetId, opts: DetachOptions): void;
    /** 독립창 닫기 = 위젯 off */
    close(id: WidgetId): void;
    /** 독립창을 메인 캔버스로 되돌림 (p19 드레그 인) */
    reattach(id: WidgetId): void;
    setPinned(id: WidgetId, on: boolean): void;
    list(): Promise<{ id: WidgetId; pinned: boolean }[]>;
    onChanged(cb: (list: { id: WidgetId; pinned: boolean }[]) => void): () => void;
    /** 독립창 헤더 드래그 (창 이동 + 자석 + 메인 창 위 드래그 인 감지) */
    dragStart(screenX: number, screenY: number): void;
    dragMove(screenX: number, screenY: number): void;
    dragEnd(screenX: number, screenY: number): void;
    /** 메인 창: 독립창이 메인 창 위를 지나가는 중 (null = 벗어남) */
    onDragOver(cb: (p: DragPoint | null) => void): () => void;
    onDrop(cb: (p: DragPoint) => void): () => void;
  };
  /** 방송 스튜디오 창 (electron/main.ts) */
  studio?: {
    /** 스튜디오 창 열기 (이미 있으면 앞으로) */
    open(): void;
    /** 리모컨 창을 앞으로 (widget: 그 위젯을 강조) */
    showRemote(widget?: string): void;
    /** 스튜디오 창 → 메인 프로세스: 송출 상태 */
    setLive(live: StudioLive): void;
    getLive(): Promise<StudioLive>;
    /** 리모컨 창: 스튜디오 송출 상태가 바뀜 */
    onLive(cb: (live: StudioLive) => void): () => void;
    /** 스튜디오 창: 방송 중에 창을 닫으려 함 → 확인 모달 */
    onConfirmClose(cb: () => void): () => void;
    /** 확인 뒤 스튜디오 창 닫기 */
    closeNow(): void;
    onFocusWidget(cb: (id: string) => void): () => void;
  };
  /** 방송 송출 엔진 (electron/stream.ts) — 스튜디오 창에서 쓴다 */
  stream?: {
    capabilities(): Promise<StreamCapabilities>;
    start(o: StreamStartOptions): Promise<{ ok: true } | { ok: false; error: string }>;
    stop(): void;
    getState(): Promise<EngineState>;
    scene(scene: ProgramScene): void;
    saveKey(key: string): Promise<void>;
    clearKey(): Promise<void>;
    onState(cb: (s: EngineState) => void): () => void;
    onStats(cb: (s: EngineStats) => void): () => void;
    onLevels(cb: (l: Record<string, number>) => void): () => void;
  };
  /** 숨은 방송 화면 창(#/program) 전용 */
  program?: {
    onScene(cb: (p: { scene: ProgramScene; width: number; height: number }) => void): () => void;
    audio(buf: ArrayBuffer): void;
    levels(l: Record<string, number>): void;
    log(text: string): void;
  };
  sync: {
    post(msg: unknown): void;
    on(cb: (msg: unknown) => void): () => void;
  };
  /** 투네이션 실시간 후원 수신 (알림창 웹소켓) */
  toonation: {
    connect(alertboxUrlOrKey: string): Promise<{ ok: true } | { ok: false; error: string }>;
    disconnect(): Promise<void>;
    rawMessages(): Promise<unknown[]>;
    onStatus(cb: (s: LiveStatus) => void): () => void;
    onDonation(cb: (d: Donation) => void): () => void;
  };
  /** 투네이션 서버(개발 서버) 연동 (electron/toonaServer.ts) */
  server: {
    info(): Promise<ServerInfo>;
    configure(host: string, wsBase: string, apiHost?: string): Promise<ServerInfo>;
    /** 2단계 위젯의 범용 요청 */
    call(c: ServerCall): Promise<HttpResult & { saved?: string }>;
    /** 투네이션 도메인의 텍스트 받기 (그림 후원 획 데이터) */
    fetchText(url: string): Promise<string | null>;
    /** 투네이션 웹 로그인 창 (캡차·SNS는 웹페이지가 처리) */
    loginWeb(): Promise<LoginResult>;
    /** 연결된 방송 채널(채팅용)을 다시 받는다 */
    refreshChannels(): Promise<void>;
    /** 웹 리모컨 주소(…/widget/controller/<해시>)로 연결 */
    loginController(url: string): Promise<LoginResult>;
    logout(): Promise<void>;
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    fetch(what: ServerFetch): Promise<HttpResult>;
    command(c: ServerCommand): Promise<HttpResult>;
    /** 연동 기록(요청·응답·웹소켓 메시지)을 파일로 저장 */
    exportLog(): Promise<{ ok: boolean; path?: string }>;
    /** 실제 방송 채팅 연결 (트위치 IRC·치지직 채팅, 읽기 전용) */
    chatStart(channels: { twitch?: string; chzzk?: string }): Promise<void>;
    chatStop(): Promise<void>;
    onEvent(cb: (ev: ServerEvent) => void): () => void;
  };
  setShortcuts(list: Shortcut[]): Promise<{ id: string; ok: boolean }[]>;
  onShortcut(cb: (action: string) => void): () => void;
  /** 자동 업데이트 (electron/updater.ts). 설치된 앱에서만 새 버전을 확인한다 */
  updates: {
    status(): Promise<UpdateStatus>;
    /** 지금 버전, [자동으로 확인] 설정, 설치된 앱인지 */
    info(): Promise<{ version: string; autoCheck: boolean; packaged: boolean }>;
    /** [지금 확인] */
    check(): Promise<void>;
    setAutoCheck(on: boolean): Promise<void>;
    /** 받기 시작. 다 받으면 앱이 닫히고 설치된 뒤 다시 실행된다 */
    download(): Promise<void>;
    /** [나중에]: 이번 실행 동안 다시 묻지 않는다 */
    dismiss(): Promise<void>;
    onStatus(cb: (s: UpdateStatus) => void): () => void;
  };
  openExternal(url: string): void;
  quit(): void;
}

declare global {
  interface Window {
    toona?: DesktopBridge;
  }
}

export const desktop: DesktopBridge | undefined = typeof window === 'undefined' ? undefined : window.toona;
export const isDesktop = !!desktop;

/** 새 창 링크. 설치형에서는 기본 브라우저로 연다. */
export function openUrl(url: string) {
  if (desktop) desktop.openExternal(url);
  else window.open(url, '_blank', 'noopener');
}
