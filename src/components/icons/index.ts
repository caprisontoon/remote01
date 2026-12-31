// 리모컨 전용 아이콘 모음 (그리는 규칙은 shape.tsx). 화면 코드는 이 파일에서만 불러온다.
import { box, circle, createIcon, fill, line } from './shape';

export type { RemoteIcon } from './shape';

/* ── 위젯 (Dock·모바일 위젯 목록) ── */
export const DonationsIcon = createIcon({
  front: [circle(5, 5.6, 2.6), circle(5, 12, 2.6), circle(5, 18.4, 2.6)],
  back: [box(10, 3.8, 12, 3.6, 1.8), box(10, 10.2, 12, 3.6, 1.8), box(10, 16.6, 8, 3.6, 1.8)],
});
export const QuickIcon = createIcon({
  // 로고의 겹친 동그라미 두 개 = 일시 정지 버튼 + 스킵 버튼
  front: [circle(8.8, 8.8, 7)],
  holes: [line('M6.7 6.5v4.6', 2.2), line('M10.9 6.5v4.6', 2.2)],
  back: [circle(16, 16, 6.2)],
  backHoles: [fill('M14.9 14.4l3 2-3 2z', 1.2)],
});
export const PendingIcon = createIcon({
  front: [circle(15, 15, 7.2)],
  holes: [line('M15 11.2V15l2.6 1.7', 2.1)],
  back: [box(1.8, 2.8, 16.4, 14.6, 4.2)],
  backHoles: [line('M5.8 7.2h8', 1.9)],
});
export const VolumeIcon = createIcon({
  front: [fill('M3.4 9.3h3.2L11.4 5v14L6.6 14.7H3.4z', 2.6)],
  back: [line('M15.7 8.8a4.6 4.6 0 0 1 0 6.4', 2.5), line('M18.9 5.4a9.4 9.4 0 0 1 0 13.2', 2.5)],
});
export const UsageIcon = createIcon({
  front: [circle(13, 7.9, 6.3)],
  holes: [line('M13 5.1v5.6', 2.3), line('M10.2 7.9h5.6', 2.3)],
  back: [box(1.6, 13.4, 4.4, 8.8, 1.6), fill('M8.2 15.2c2.4-1.1 4.3-.5 5.8 1h2.4c1.4 0 1.7 1.6.6 2l3.2-1.7c1.2-.6 2 .8 1 1.6l-4.4 3.1c-.8.5-1.6.6-2.6.4l-6-1.1z', 1)],
});
export const BellIcon = createIcon({
  front: [fill('M12 3.2c-3.7 0-6 2.7-6 6.1 0 3.6-1 4.9-1.9 6.1-.5.7-.1 1.4.7 1.4h14.4c.8 0 1.2-.7.7-1.4-.9-1.2-1.9-2.5-1.9-6.1 0-3.4-2.3-6.1-6-6.1z', 1.6)],
  back: [circle(12, 18.9, 3.4), circle(12, 3, 1.9)],
});
export const VideoIcon = createIcon({
  front: [box(2, 9.6, 20, 12.2, 3.6)],
  holes: [fill('M10.4 13.2l4.4 2.5-4.4 2.5z', 1.4)],
  back: [fill('M3.6 6.6L18.9 2.5l.8 3L4.4 9.6z', 2.2)],
  backHoles: [line('M8.2 3.8l2 5', 1.6), line('M13.6 2.4l2 5', 1.6)],
});
export const DrawBoxIcon = createIcon({
  // 별(상품)이 든 뽑기 상자
  front: [box(3.2, 9.6, 17.6, 12.2, 3.4)],
  holes: [fill('M12 12.7l1 2.1 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3-1.7-1.6 2.3-.3z', 0.9)],
  back: [box(1.6, 2.6, 20.8, 6.4, 2.4)],
});
export const VoteIcon = createIcon({
  front: [box(2.2, 12.6, 19.6, 9.2, 3)],
  holes: [line('M7.6 16.2h8.8', 2.1)],
  back: [box(5.8, 1.8, 12.4, 14, 2.8)],
  backHoles: [line('M9.2 6.7l2.1 2.1 3.7-4', 2)],
});
export const CrewIcon = createIcon({
  front: [circle(8.8, 7.6, 4.4), fill('M2.4 20c0-3.7 2.8-6 6.4-6s6.4 2.3 6.4 6c0 .6-.4 1-1 1H3.4c-.6 0-1-.4-1-1z', 1.2)],
  back: [circle(16.4, 8.4, 3.6), fill('M12 20c0-3.4 1.6-5.6 4.6-5.6 3 0 5 2 5 5.2 0 .6-.4 1-1 1H12z', 1.2)],
});
export const MegaphoneIcon = createIcon({
  front: [fill('M3.4 9.4h4.4l8.4-4.6v13.4L7.8 13.9H3.4z', 2.8)],
  back: [fill('M5.4 13h4l1.4 7.4H7z', 2.2), line('M19.6 7.6l2-1.4', 2.4), line('M20.2 11.5h2.2', 2.4), line('M19.6 15.4l2 1.4', 2.4)],
});
export const ChatIcon = createIcon({
  front: [fill('M12.2 8.6h6.4a3 3 0 0 1 3 3v4.2a3 3 0 0 1-3 3h-.2v2.6l-3.4-2.6h-2.8a3 3 0 0 1-3-3v-4.2a3 3 0 0 1 3-3z', 1)],
  holes: [line('M12.6 12.2h6', 1.7), line('M12.6 15.4h3.4', 1.7)],
  back: [fill('M5.6 2.8h7.8a3.2 3.2 0 0 1 3.2 3.2v5a3.2 3.2 0 0 1-3.2 3.2H8.6L4.8 17v-2.9A3.2 3.2 0 0 1 2.4 11V6a3.2 3.2 0 0 1 3.2-3.2z', 1)],
});

/* ── 상단 바·위젯 제목줄 ── */
export const PinIcon = createIcon({
  front: [fill('M13.7 3.3l7 7-1.2 1-1.9-.2-3.6 3.6.1 3-1.2 1.2-7.8-7.8 1.2-1.2 3 .1 3.6-3.6-.2-1.9z', 2.2)],
  back: [line('M8.2 15.8l-4.8 4.8', 2.8)],
});
export const ImageIcon = createIcon({
  front: [fill('M4.4 19l5-6.2 3.4 3.8 2.4-2.6 4.4 5z', 2.4), circle(16, 8.4, 2.1)],
  back: [box(1.8, 3, 20.4, 18.4, 4.6)],
});
export const SettingsIcon = createIcon({
  front: [
    circle(12, 12, 7.4),
    ...[0, 45, 90, 135].map((deg) => {
      const x = 8.7 * Math.cos((deg * Math.PI) / 180);
      const y = 8.7 * Math.sin((deg * Math.PI) / 180);
      return line(`M${12 - x} ${12 - y}L${12 + x} ${12 + y}`, 4);
    }),
  ],
  holes: [circle(12, 12, 3.7)],
});
export const DetachIcon = createIcon({
  front: [line('M12.4 11.6L20 4', 2.8), line('M14 3.6h6.4V10', 2.8)],
  back: [box(2.4, 6, 15.6, 15.6, 4.2)],
});
export const UndoIcon = createIcon({ front: [line('M8.4 4.4L3.6 9.2l4.8 4.8', 2.8), line('M4.4 9.2h9.8a5.2 5.2 0 0 1 0 10.4H9.6', 2.8)] });
export const CloseIcon = createIcon({ front: [line('M6 6l12 12', 3), line('M18 6L6 18', 3)] });
export const LayersIcon = createIcon({
  front: [fill('M12 3.4l8 4.4-8 4.4-8-4.4z', 2.4)],
  back: [line('M3.6 12.6l8.4 4.6 8.4-4.6', 2.6), line('M3.6 17l8.4 4.4 8.4-4.4', 2.4)],
});

/* ── 재생·후원 조작 ── */
export const PauseIcon = createIcon({ front: [box(4.6, 4, 5.4, 16, 2.4), box(14, 4, 5.4, 16, 2.4)] });
export const PlayIcon = createIcon({ front: [fill('M7.6 5.6L18.4 12 7.6 18.4z', 4)] });
export const SkipIcon = createIcon({
  front: [fill('M5 6.2l9.4 5.8L5 17.8z', 3.4)],
  back: [box(17.8, 4.2, 3.8, 15.6, 1.9)],
});
export const BanIcon = createIcon({ front: [line('M3.8 12a8.2 8.2 0 1 0 16.4 0a8.2 8.2 0 1 0-16.4 0z', 3), line('M6.4 6.4l11.2 11.2', 3)] });
export const AddToBoardIcon = createIcon({
  front: [line('M17 12.4v9.2', 2.8), line('M12.4 17h9.2', 2.8)],
  back: [box(2, 2.4, 17.6, 17.2, 4.4)],
});
export const FilterIcon = createIcon({
  front: [circle(8.4, 7, 3.2), circle(15.6, 17, 3.2)],
  back: [line('M3.2 7h17.6', 2.6), line('M3.2 17h17.6', 2.6)],
});
export const SortIcon = createIcon({
  front: [line('M6.8 4.2v15', 2.8), line('M3 15.6l3.8 3.8 3.8-3.8', 2.8)],
  back: [line('M13.4 5.4h8', 2.8), line('M13.4 12h5.6', 2.8), line('M14.4 18.6h2', 2.8)],
});
export const CheckIcon = createIcon({ front: [line('M4.8 12.6l4.8 4.8L19.4 7', 3.2)] });

/* ── 목록·편집 ── */
export const PencilIcon = createIcon({
  front: [fill('M4.6 15.4l7.8-7.8 4 4-7.8 7.8-4.8.8z', 2.2)],
  back: [fill('M14.8 5.2l1.4-1.4a1.6 1.6 0 0 1 2.2 0l1.8 1.8a1.6 1.6 0 0 1 0 2.2l-1.4 1.4z', 1.6), line('M14.4 21h6.4', 2.2)],
});
export const TrashIcon = createIcon({
  front: [fill('M5.6 9.4h12.8l-1 11H6.6z', 2.6)],
  holes: [line('M10 12.8v4.6', 1.8), line('M14 12.8v4.6', 1.8)],
  back: [line('M3.6 5.6h16.8', 2.8), line('M9.4 3h5.2', 2.4)],
});
export const SearchIcon = createIcon({ front: [line('M4 10.4a6.4 6.4 0 1 0 12.8 0a6.4 6.4 0 1 0-12.8 0z', 3)], back: [line('M16 16l4.6 4.6', 3.4)] });

/* ── 방향·창 버튼 (한 가지 색의 굵은 선) ── */
export const ChevronLeftIcon = createIcon({ front: [line('M14.8 5.4L8.2 12l6.6 6.6', 3)] });
export const ChevronRightIcon = createIcon({ front: [line('M9.2 5.4l6.6 6.6-6.6 6.6', 3)] });
export const ChevronUpIcon = createIcon({ front: [line('M5.4 14.8L12 8.2l6.6 6.6', 3)] });
export const ChevronDownIcon = createIcon({ front: [line('M5.4 9.2l6.6 6.6 6.6-6.6', 3)] });
export const FirstIcon = createIcon({ front: [line('M11.4 6L5.4 12l6 6', 2.8)], back: [line('M18.6 6l-6 6 6 6', 2.8)] });
export const LastIcon = createIcon({ front: [line('M12.6 6l6 6-6 6', 2.8)], back: [line('M5.4 6l6 6-6 6', 2.8)] });
export const ArrowLeftIcon = createIcon({ front: [line('M11 5l-7 7 7 7', 2.8), line('M4.6 12h15.6', 2.8)] });
export const ArrowRightIcon = createIcon({ front: [line('M13 5l7 7-7 7', 2.8), line('M19.4 12H3.8', 2.8)] });
export const ArrowUpIcon = createIcon({ front: [line('M5 11l7-7 7 7', 2.8), line('M12 4.6v15.6', 2.8)] });
export const SwapIcon = createIcon({ front: [line('M7.4 3.6L3.4 7.6l4 4', 2.6), line('M4.2 7.6h16', 2.6)], back: [line('M16.6 12.4l4 4-4 4', 2.6), line('M19.8 16.4h-16', 2.6)] });
export const MinusIcon = createIcon({ front: [line('M5 12h14', 3)] });
export const PlusIcon = createIcon({ front: [line('M12 5v14', 3), line('M5 12h14', 3)] });
export const MaximizeIcon = createIcon({ front: [line('M7 4.4h10A2.6 2.6 0 0 1 19.6 7v10a2.6 2.6 0 0 1-2.6 2.6H7A2.6 2.6 0 0 1 4.4 17V7A2.6 2.6 0 0 1 7 4.4z', 2.6)] });
export const RestoreIcon = createIcon({
  front: [line('M5.6 8.6h7.8a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H5.6a2 2 0 0 1-2-2v-7.8a2 2 0 0 1 2-2z', 2.4)],
  back: [line('M9 3.6h9.4a2 2 0 0 1 2 2V15', 2.4)],
});

/* ── 위젯을 놓을 자리 (캔버스 가장자리) ── */
const PANEL = [box(2, 2.6, 20, 18.8, 4.6)];
export const PanelTopIcon = createIcon({ front: [box(5, 5.6, 14, 4.6, 1.6)], back: PANEL });
export const PanelBottomIcon = createIcon({ front: [box(5, 13.8, 14, 4.6, 1.6)], back: PANEL });
export const PanelLeftIcon = createIcon({ front: [box(5, 5.6, 4.8, 12.8, 1.6)], back: PANEL });
export const PanelRightIcon = createIcon({ front: [box(14.2, 5.6, 4.8, 12.8, 1.6)], back: PANEL });

/* ── 설정·벽지·위젯 안의 작은 아이콘 ── */
export const WidgetsIcon = createIcon({
  front: [box(2.4, 2.4, 8.6, 8.6, 2.8), box(13, 13, 8.6, 8.6, 2.8), box(2.4, 13, 8.6, 8.6, 2.8)],
  back: [circle(17.3, 6.7, 4.3)],
});
export const ResetIcon = createIcon({ front: [line('M5.2 8.2A8 8 0 1 1 4 12.6', 2.8), line('M4.6 3.6v5h5', 2.8)] });
export const RefreshIcon = createIcon({
  front: [line('M4 11a8.2 8.2 0 0 1 14.4-4.2l1.4 1.6', 2.7), line('M20.2 3.8v4.8h-4.8', 2.7)],
  back: [line('M20 13a8.2 8.2 0 0 1-14.4 4.2l-1.4-1.6', 2.7), line('M3.8 20.2v-4.8h4.8', 2.7)],
});
export const DownloadIcon = createIcon({
  front: [line('M12 3.4v11', 2.8), line('M7.2 10l4.8 4.8 4.8-4.8', 2.8)],
  back: [line('M3.8 16.4v1.8a2.6 2.6 0 0 0 2.6 2.6h11.2a2.6 2.6 0 0 0 2.6-2.6v-1.8', 2.8)],
});
export const FileDownIcon = createIcon({
  front: [line('M16.4 12v8.4', 2.6), line('M12.8 17.2l3.6 3.6 3.6-3.6', 2.6)],
  back: [fill('M5.8 2.6h7l5.6 5.6v12H5.8z', 2.6)],
});
export const CopyIcon = createIcon({ front: [box(8.4, 8.4, 13.2, 13.2, 3.8)], back: [box(2.4, 2.4, 13.2, 13.2, 3.8)] });
export const SaveIcon = createIcon({
  front: [fill('M4 4h12.4L20 7.6V20H4z', 3)],
  holes: [line('M8.4 7.2h5.2', 2.4), circle(12, 14.8, 2.7)],
});
const EYE = fill('M2.6 12C4.6 8 8 5.8 12 5.8s7.4 2.2 9.4 6.2c-2 4-5.4 6.2-9.4 6.2S4.6 16 2.6 12z', 1.8);
export const EyeIcon = createIcon({ front: [circle(12, 12, 3.4)], back: [EYE] });
export const EyeOffIcon = createIcon({ front: [line('M4.4 4.4l15.2 15.2', 2.8)], back: [EYE], backHoles: [circle(12, 12, 3)] });
export const TimerIcon = createIcon({
  front: [circle(12, 13.6, 8.2)],
  holes: [line('M12 9.4v4.4l2.6 1.6', 2.2)],
  back: [line('M9.6 2.6h4.8', 2.4), line('M19.4 5.4l1.2 1.2', 2.4)],
});
export const ScheduleIcon = createIcon({
  front: [circle(16.4, 16.4, 5.8)],
  holes: [line('M16.4 13.6v3l1.8 1.1', 1.9)],
  back: [box(2, 4, 17.6, 16.6, 4), line('M6.8 2.6v3', 2.4), line('M14.8 2.6v3', 2.4)],
  backHoles: [line('M5.8 10h10', 1.8)],
});
export const HistoryIcon = createIcon({
  front: [line('M12 7.6v4.8l3.2 2', 2.7)],
  back: [line('M4.8 8A8.4 8.4 0 1 1 3.6 12.4', 2.7), line('M4.2 3.8v4.6h4.6', 2.7)],
});
export const FlameIcon = createIcon({
  front: [fill('M12 12.6c1.8 1.8 3.2 3.2 3.2 5.2a3.2 3.2 0 0 1-6.4 0c0-2 1.4-3.4 3.2-5.2z', 0.8)],
  back: [fill('M12.6 2.8c.6 3.4 6.4 5.6 6.4 11.4a7 7 0 0 1-14 0c0-2.6 1.2-4.4 2.6-5.8.4 1.4 1 2.2 1.8 2.6-.2-3.4 1-6.4 3.2-8.2z', 1.2)],
});
export const TargetIcon = createIcon({ front: [circle(12, 12, 3.6)], back: [line('M3.6 12a8.4 8.4 0 1 0 16.8 0a8.4 8.4 0 1 0-16.8 0z', 3)] });
export const HelpIcon = createIcon({
  front: [circle(12, 12, 9.8)],
  holes: [line('M9.4 9.4a2.7 2.7 0 1 1 3.9 2.4c-.9.4-1.3.9-1.3 1.7', 2.2), circle(12, 17, 1.4)],
});
export const WrenchIcon = createIcon({
  front: [fill('M20.4 7.2a5.4 5.4 0 0 1-7.2 6.2l-6.4 6.4a1.9 1.9 0 0 1-2.7-2.7l6.4-6.4a5.4 5.4 0 0 1 6.2-7.2l-2.9 2.9.6 2.8 2.8.6z', 1.8)],
});

/* ── 개발 서버 연결 안내 ── */
export const BuildingIcon = createIcon({
  front: [box(3, 2.2, 11.6, 19.6, 3)],
  holes: [line('M7 7h3.6', 2.1), line('M7 11.4h3.6', 2.1), line('M8.8 17v4', 2.8)],
  back: [box(11, 8.8, 10.4, 13, 3)],
});
export const KeyIcon = createIcon({
  front: [circle(8, 15.6, 5.8)],
  holes: [circle(7.4, 16.2, 2)],
  back: [line('M11.6 12L20 3.6', 3), line('M16 8l3 3', 2.8)],
});
export const MonitorIcon = createIcon({ front: [box(2, 3, 20, 13.8, 3.6)], holes: [line('M6.4 12.4h5', 2.1)], back: [line('M12 17v3.4', 3), line('M7.8 20.8h8.4', 2.4)] });
export const ClickIcon = createIcon({
  front: [fill('M9.4 9.4l11.2 4.2-4.8 2.2-2.2 4.8z', 2.4)],
  back: [line('M8.6 2.6v2.6', 2.6), line('M2.6 8.6h2.6', 2.6), line('M4.2 4.2l1.6 1.6', 2.6), line('M13 4.2l-1.4 1.6', 2.6), line('M4.2 13l1.6-1.4', 2.6)],
});
export const SignalIcon = createIcon({
  front: [circle(12, 12, 3)],
  back: [line('M7.4 7.4a6.5 6.5 0 0 0 0 9.2', 2.5), line('M16.6 7.4a6.5 6.5 0 0 1 0 9.2', 2.5), line('M4 4a11.3 11.3 0 0 0 0 16', 2.5), line('M20 4a11.3 11.3 0 0 1 0 16', 2.5)],
});
export const ShieldAlertIcon = createIcon({
  front: [fill('M12 2.8l7.8 2.8v5.8c0 4.8-3.2 8.2-7.8 9.8-4.6-1.6-7.8-5-7.8-9.8V5.6z', 1.8)],
  holes: [line('M12 7.6v5', 2.5), circle(12, 16.4, 1.5)],
});
export const UserIcon = createIcon({ front: [circle(12, 7.4, 4.8)], back: [fill('M4 20.2c0-3.8 3.4-6.2 8-6.2s8 2.4 8 6.2c0 .5-.4.8-.8.8H4.8c-.4 0-.8-.3-.8-.8z', 1.4)] });
export const WifiOffIcon = createIcon({
  front: [line('M4.4 4.4l15.2 15.2', 2.8)],
  back: [line('M2.8 9.4a13.4 13.4 0 0 1 18.4 0', 2.7), line('M6.4 13.4a8.2 8.2 0 0 1 11.2 0', 2.7), circle(12, 18.6, 2)],
});
