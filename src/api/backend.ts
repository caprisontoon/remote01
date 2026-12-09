// 리모컨 백엔드 인터페이스 (RemoteBackend): 화면이 api.xxx로 부르는 동작 목록.
// 구현은 둘이다: MockBackend(mock.ts, 체험용 목업)와 ServerBackend(serverBackend.ts, 투네이션 서버). 둘 다 BaseBackend(base.ts)를 물려받는다.
// state/app.ts가 데이터 연결에 맞는 쪽을 만들어 api로 내보내고, 분리된 위젯 창의 요청도 메인 창의 백엔드로 넘긴다.
// 동작을 더하려면: 여기에 메서드 → 두 백엔드에 구현 (두 모드가 같으면 BaseBackend 한 곳에).
import type { WallpaperBoard, WallpaperItem, WallpaperSave } from '../lib/wallpaper';
import type { AlertKey, Donation, DrawingPoint, Notice, QuickKind, UsageKey, VolumeKey, VoteForm } from '../types';
import type { LiveStatus } from './toonation';
import type { LoginMethodId, PasswordLoginInput } from '../platform';

export interface DrawSearchQuery {
  boardId: string | 'all';
  from: string; // YYYY-MM-DD
  to: string;
  field: 'all' | 'nickname' | 'cash' | 'prize';
  keyword: string;
}

export interface DrawSearchResult {
  /** 최근 순, 최대 1,000건 */
  items: Donation[];
  /** 1,000건 초과 여부 (p49 ②) */
  overLimit: boolean;
}

/**
 * 리모컨이 서버에 요청하는 동작 목록.
 * 목업(MockBackend)과 투네이션 서버(ServerBackend)가 같은 모양으로 구현해, 화면은 어느 쪽인지 몰라도 된다.
 */
export interface RemoteBackend {
  // 세션
  login(id: string, password: string, keep: boolean): Promise<{ ok: true } | { ok: false; reason: 'mismatch' | 'failed' }>;
  loginWithSns(provider: string): Promise<{ ok: true } | { ok: false; reason: 'failed' }>;
  selectAccount(accountId: string): void;
  /** 투네이션 서버(개발 서버) 로그인: web = 투네이션 웹 로그인 창, controller = 웹 리모컨 주소 */
  /** 투네이션 서버 로그인. 어떤 방식을 보여 줄지는 electron/server/endpoints.ts의 LOGIN_METHODS */
  serverLogin(kind: LoginMethodId, value?: string | PasswordLoginInput): Promise<{ ok: true } | { ok: false; error: string }>;
  logout(): void;
  /** 서버 모드: 알림 목록·리모컨 설정을 다시 받는다 */
  serverReload(): Promise<void>;
  installUpdate(): void;
  retryMaintenance(): void;
  /** 이용 정지 화면에서 로그아웃 */
  leaveSuspended(): void;
  dismissAd(hideToday: boolean): void;
  /** 투네애드 약관 동의(true)/거절(false). 결과 문구를 돌려준다 (실패하면 팝업 유지) */
  answerAdTerms(agree: boolean): Promise<{ ok: boolean; message: string }>;
  /** 투네애드 약관 팝업 닫기 (hideToday: 오늘 하루 열지 않음) */
  closeAdTerms(hideToday: boolean): void;
  /** 기프트 도착 팝업 닫기 (blockDays: 0 = 그냥 닫기, 1 = 오늘 하루, 7 = 7일 동안 열지 않음) */
  closeDelivery(blockDays: 0 | 1 | 7): void;
  setNotice(notice: Notice): void;

  // 알림
  readAlarm(id: string): void;
  readAllAlarms(): void;

  // 후원 리스트
  replay(donationId: string): void;
  block(donorId: string): void;
  unblock(donorId: string): void;
  /** 후원 리스트 [벽지]: 벽지 창을 열고 그 후원을 카드로 보낸다 */
  registerWallpaper(donationId: string): void;
  // 벽지 창 (기존 앱 벽지 관리창)
  loadWallpaper(): Promise<WallpaperBoard | { error: string }>;
  /** 배치 저장. 성공하면 서버가 돌려준 새 목록 */
  saveWallpaper(p: WallpaperSave): Promise<WallpaperItem[] | null>;
  /** 숨김(방송 화면에서 벽지 전체 숨기기) 즉시 저장 */
  setWallpaperHidden(hidden: boolean): Promise<boolean>;
  /** 벽지 창이 받은 후원을 목록에서 뺀다 */
  takeWallpaperInbox(keys: string[]): void;
  markSeen(tab: 'all' | 'game' | 'draw'): void;
  completeDraws(ids: string[]): void;
  searchDraws(query: DrawSearchQuery): Promise<DrawSearchResult>;

  // 퀵 제어
  togglePause(kind: QuickKind): void;
  skip(kind: QuickKind): void;

  // 대기 중인 후원
  acceptPending(id: string): void;
  rejectPending(id: string): void;
  resolveQuest(id: string, success: boolean): void;
  pickLuckyBox(id: string, box: number): void;
  startPlay(id: string): void;
  submitPlay(id: string, answer: string): void;
  giveUpPlay(id: string): void;

  // 제어
  setVolume(key: VolumeKey, value: number): void;
  setUsageMaster(on: boolean): void;
  setUsage(key: UsageKey, on: boolean): void;
  setAlert(key: AlertKey, on: boolean): void;
  setVideo(patch: Partial<{ autoplay: boolean; audioOnly: boolean }>): void;
  setDrawingAutoplay(on: boolean): void;
  /** 그림 후원 미리보기 획 (대기 중인 그림 후원) */
  drawingStrokes(pendingId: string): Promise<DrawingPoint[] | null>;

  // 투표
  startVote(form: VoteForm): void;
  pauseVote(): void;
  resumeVote(): void;
  endVote(): void;
  /** 시간 수정: 투표 시간을 새 총 시간(초)으로 바꾼다 (기존 앱 changetime과 같은 의미) */
  setVoteTime(totalSeconds: number): void;

  // 크루 후원
  startCrew(): void;
  endCrew(): void;
  /** 방송 중 크루 후원 점수·기여도 수동 수정 (1.5차 p5). delta는 부호 포함, 점수 이벤트 배수는 적용하지 않는다 */
  adjustCrew(memberId: string, field: 'score' | 'contribution', delta: number): void;
  closeCrewResult(): void;
  /** 크루 방송 상태를 서버에서 다시 받는다 (크리에이터 페이지에서 시작·종료한 방송 반영) */
  refreshCrew(): void;

  // 투네애드
  playAd(id: string): void;
  skipAd(id: string): void;
  setAdAutoPlay(on: boolean): void;

  // 실시간 후원 수신 (투네이션 알림창 웹소켓)
  setLiveStatus(status: LiveStatus): void;
  ingestLive(donation: Donation): void;

  toast(message: string, tone?: 'info' | 'error', durationMs?: number): void;
  dismissToast(id: number): void;
}

export type BackendMethod = keyof RemoteBackend;
