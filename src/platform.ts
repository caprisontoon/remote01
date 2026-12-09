// 설치형(Electron) 리모컨에서만 있는 기능의 브리지. 웹 리모컨에서는 window.toona가 없다.
import type { Donation, Shortcut, WidgetId } from './types';
import type { LiveStatus } from './api/toonation';
import type { HttpResult, LoginResult, ServerCall, ServerCommand, ServerEvent, ServerFetch, ServerInfo } from './api/toonaServer';
// 로그인 방법의 이름·입력 모양은 메인 프로세스와 같은 파일을 쓴다.
// shared.ts는 electron·Node 모듈을 가져오지 않는 타입·상수뿐이라 화면 빌드에 넣어도 된다.
import type { LoginMethodId, LoginMethodInfo, PasswordLoginInput } from '../electron/server/login/shared';

export type { LoginMethodId, LoginMethodInfo, PasswordLoginInput };
/** 사용자가 로그인 창을 직접 닫았을 때 오는 오류 문구 (이 문구면 화면은 오류 안내를 띄우지 않는다) */
export { LOGIN_CANCELLED } from '../electron/server/login/shared';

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

export interface DesktopBridge {
  platform: string;
  window: {
    minimize(): void;
    toggleMaximize(): void;
    /** 지금 창이 최대화됐는지, 바뀔 때 알림 (두 번 클릭·Windows 스냅 등 버튼 밖에서 바뀌어도 맞게) */
    isMaximized?(): Promise<boolean>;
    onMaximized?(cb: (maximized: boolean) => void): () => void;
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
  /** 벽지 관리창 (기존 앱과 같이 별도 창 하나) */
  wallpaper?: {
    open(): void;
    close(): void;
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
  /** 투네이션 서버(개발 서버) 연동 (electron/server/toonaServer.ts) */
  server: {
    info(): Promise<ServerInfo>;
    configure(host: string, wsBase: string, apiHost?: string): Promise<ServerInfo>;
    /** 2단계 위젯의 범용 요청 */
    call(c: ServerCall): Promise<HttpResult & { saved?: string }>;
    /** 투네이션 도메인의 텍스트 받기 (그림 후원 획 데이터) */
    fetchText(url: string): Promise<string | null>;
    /** 로그인 화면에 보여 줄 로그인 방법 (보여 줄 순서대로. 메인 프로세스의 endpoints.ts LOGIN_METHODS가 정한다) */
    loginMethods(): Promise<LoginMethodInfo[]>;
    /**
     * 로그인. 입력은 방법마다 다르다: web = 없음, controller = 웹 리모컨 주소, password = {username, password}.
     * 로그인 화면에 켜진 방법만 쓸 수 있다.
     */
    login(method: 'web'): Promise<LoginResult>;
    login(method: 'controller', url: string): Promise<LoginResult>;
    login(method: 'password', input: PasswordLoginInput): Promise<LoginResult>;
    login(method: LoginMethodId, input?: string | PasswordLoginInput): Promise<LoginResult>;
    /** login('web')의 예전 이름: 투네이션 웹 로그인 창 (캡차·SNS는 웹페이지가 처리) */
    loginWeb(): Promise<LoginResult>;
    /** 웹 리모컨 주소(…/widget/controller/<해시>)로 연결. 로그인 화면 설정과 관계없이 늘 쓸 수 있다 (설정 화면용) */
    loginController(url: string): Promise<LoginResult>;
    /** 연결된 방송 채널(채팅용)을 다시 받는다 */
    refreshChannels(): Promise<void>;
    logout(): Promise<void>;
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    fetch(what: ServerFetch): Promise<HttpResult>;
    command(c: ServerCommand): Promise<HttpResult>;
    /** 연동 기록(요청·응답·웹소켓 메시지)을 파일로 저장 */
    exportLog(): Promise<{ ok: boolean; path?: string }>;
    /** 투네애드 서비스 약관 동의(true)/거절(false) — 광고 서버 */
    toonaAdAgree?(agree: boolean): Promise<{ ok: boolean; error?: string }>;
    /** 연동 기록에 한 줄 남기기 (원인 확인용) */
    note?(text: string, body?: unknown): Promise<void>;
    /** 실제 방송 채팅 연결 (트위치 IRC·치지직 채팅, 읽기 전용) */
    chatStart(channels: { twitch?: string; chzzk?: string }): Promise<void>;
    chatStop(): Promise<void>;
    /** 재생 중인 후원 표시: 통합 알림창을 보이지 않게 열기 / 닫기 */
    alertboxStart?(url: string): Promise<void>;
    alertboxStop?(): Promise<void>;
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

/** 벽지 관리창 열기 (설치형: 별도 창, 웹: 새 창). 이미 열려 있으면 앞으로 */
export function openWallpaperWindow() {
  if (desktop?.wallpaper) return desktop.wallpaper.open();
  if (typeof window === 'undefined') return;
  const w = window.open(`${location.pathname}${location.search}#/wallpaper`, 'toona-wallpaper', 'popup=yes,width=1280,height=750');
  w?.focus();
}

export function closeWallpaperWindow() {
  if (desktop?.wallpaper) desktop.wallpaper.close();
}

/** 새 창 링크. 설치형에서는 기본 브라우저로 연다. */
export function openUrl(url: string) {
  if (desktop) desktop.openExternal(url);
  else window.open(url, '_blank', 'noopener');
}
