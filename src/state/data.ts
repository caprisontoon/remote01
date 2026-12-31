// 공유 상태의 모양(타입)과 기본값.
// RemoteData = 백엔드(목업 또는 투네이션 서버)가 채우는 데이터, Settings 기본값 = 처음 실행할 때의 설정.
// 실제 스토어를 만들고 창 사이에 나누는 일은 state/app.ts가 한다. 여기에 항목을 더하면 api/mock.ts의 initialData()도 함께 채운다.
import type { WallpaperConf, WallpaperEntry } from '../lib/wallpaper';
import type { AlertboxStateInfo } from '../api/toonaServer';
import type {
  Alarm,
  AlertKey,
  CrewState,
  Donation,
  DrawBoard,
  Notice,
  PendingItem,
  QuickKind,
  Settings,
  ToneAd,
  Toast,
  UsageKey,
  VolumeKey,
  VoteState,
} from '../types';
import { FILTER_KINDS } from '../lib/donation';
import type { LiveStatus } from '../api/toonation';
import type { MaintenanceInfo, SuspendedInfo } from '../components/StatusScreens';
import type { ChatMsg } from '../chat/engine';

export type SessionPhase = 'splash' | 'maintenance' | 'update' | 'login' | 'accounts' | 'expired' | 'suspended' | 'ready';

export interface Session {
  phase: SessionPhase;
  user?: { nickname: string; loginMethod: string; avatar?: string };
  accounts?: { id: string; nickname: string }[];
  updateProgress?: number;
  showAd: boolean;
  /** 관리자 웹에서 정한 점검 (점검 화면에 기간·문구를 보여 준다) */
  maintenance?: MaintenanceInfo;
  /** 관리자 웹에서 건 이용 정지 */
  suspended?: SuspendedInfo;
}

/** 백엔드에서 오는(=모든 창이 공유하는) 상태. */
export interface RemoteData {
  session: Session;
  notice: Notice;
  alarms: Alarm[];
  donations: Donation[];
  /** 통합 알림창에서 지금 재생 중인 후원 id (뽑기 10연차는 여러 개) */
  playingIds: string[];
  /** 광고 팝업(관리자 배너, p34) 이미지·링크 */
  banners: { image: string; url: string }[];
  /** 시작할 때 띄우는 팝업 (기존 앱): 투네애드 약관 동의, 기프트 도착(배송) */
  startup: { adTerms: boolean; delivery: { ready: number; expire: number; review: number; inventoryUrl: string } | null };
  /** 재생 중인 후원 표시용 통합 알림창 상태 (서버 연동) */
  alertbox: AlertboxStateInfo;
  blockedDonors: string[];
  /** 탭별 미확인 후원 수 (p42 ⑤) */
  unseen: { all: number; game: number; draw: number };
  pending: PendingItem[];
  paused: Record<QuickKind, boolean>;
  volume: Record<VolumeKey, number>;
  usageMaster: boolean;
  usage: Record<UsageKey, boolean>;
  alerts: Record<AlertKey, boolean>;
  video: { autoplay: boolean; audioOnly: boolean };
  /** 그림 자동 재생. OFF면 그림 후원은 대기 중인 후원에서 수락 후 재생 */
  drawingAutoplay: boolean;
  /** 치지직 이모지 (emojiId → 이미지 주소). 후원 메시지의 {:emojiId:}를 그림으로 바꾼다 */
  emojis: Record<string, string>;
  drawBoards: DrawBoard[];
  votePresets: { name: string; items: string[]; price: number; freeTickets: number; seconds: number }[];
  vote: VoteState;
  crew: CrewState;
  ads: ToneAd[];
  adAutoPlay: boolean;
  /** 후원 리스트에서 [벽지]로 보낸 후원 (벽지 창이 받아 카드로 만든다) */
  wallpaperInbox: WallpaperEntry[];
  /** 크리에이터 페이지에서 바꾼 벽지 디자인 설정 (웹소켓 480). 벽지 창이 반영한다 */
  wallpaperConf: { seq: number; conf: WallpaperConf } | null;
  toasts: Toast[];
  version: string;
  /** 투네이션 실시간 후원 수신 상태 */
  live: LiveStatus;
  /** 방송 채팅 (최근 300개, 필터로 숨길 채팅 포함). 채팅 위젯이 보여 준다 */
  chat: ChatMsg[];
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark', // 시안 2: 다크가 기본
  textScale: 100,
  language: 'ko',
  showBlockButton: true,
  keepVideoOnBlock: true,
  shortcuts: [],
  dockPinned: true,
  filters: FILTER_KINDS,
  filtersVersion: 0, // 저장된 값이 없던 예전 설정과 구분하려고 0에서 시작하고, 불러온 뒤 app.ts가 올린다
  sort: 'recent',
  columnWidths: {},
  liveAlertbox: '',
  serverAlertbox: '',
  chatTextScale: 100,
};

/** 앱 버전 = package.json version (vite.config.ts가 빌드할 때 넣는다) */
export const APP_VERSION: string = import.meta.env.VITE_APP_VERSION ?? '0.0.0';
