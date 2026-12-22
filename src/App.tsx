// 리모컨 화면의 맨 위 컴포넌트. 어떤 창인지, 로그인 단계인지, 창 폭이 어떤지에 따라 그릴 화면을 고른다.
//   벽지 관리창(#/wallpaper) → WallpaperWindow
//   분리된 위젯 창(#/widget/<id>) → DetachedWidget
//   로그인 전(스플래시·로그인·점검 등, session.phase) → shell/Entry.tsx의 진입 화면
//   로그인 후 → 창 폭 768px 이하면 MobileApp, 넘으면 PcRemote(상단 바 + 캔버스 + Dock)
// 상태는 state/app.ts(dataStore·settingsStore·layoutStore)와 state/ui.ts(uiStore)를 쓰고,
// 설치형 전용 기능(독립창 목록·전역 단축키·실시간 후원 수신)은 platform.ts의 desktop 브리지로 연결한다.
import { useEffect, useState } from 'react';
import { dataSource } from './lib/dataSource';
import { api, dataStore, detachedWidgetId, isWallpaperWindow, settingsStore } from './state/app';
import { uiStore } from './state/ui';
import { useStore } from './state/store';
import { MOBILE_MAX_WIDTH, useData } from './lib/hooks';
import { desktop } from './platform';
import type { ShortcutAction, WidgetId } from './types';
import { Toasts } from './components/ui';
import { Canvas } from './shell/Canvas';
import { DOCK_HEIGHT, Dock } from './shell/Dock';
import { Accounts, AdPopup, Expired, Login, Maintenance, Splash, Suspended, Update } from './shell/Entry';
import { PresetsButton, PresetsPanel } from './shell/Presets';
import { SettingsModal } from './shell/Settings';
import { EntryBar, TitleBar } from './shell/TitleBar';
import { WallpaperWindow } from './shell/Wallpaper';
import { StartupPopups } from './shell/StartupPopups';
import { DetachedWidget } from './shell/Detached';
import { MobileApp } from './mobile/MobileApp';
import { UpdatePrompt } from './shell/UpdatePrompt';
import { listenWebWindows } from './shell/webWindows';
import { WIDGETS } from './widgets/meta';

/** 테마(다크/라이트)와 텍스트 크기(100/125/150%, p14)를 html에 적용한다. 색은 CSS 변수, 글자는 rem이라 여기 하나로 바뀐다. */
function useTheme() {
  const theme = useStore(settingsStore, (s) => s.theme);
  const scale = useStore(settingsStore, (s) => s.textScale);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);
  useEffect(() => {
    document.documentElement.style.fontSize = `${scale}%`;
  }, [scale]);
}

/** 가로가 768px 이하면 웹 모바일 화면(p88~). 설치형도 창을 좁히면 같은 화면으로 바뀐다 */
function useIsMobile() {
  const [mobile, setMobile] = useState(() => window.innerWidth <= MOBILE_MAX_WIDTH);
  useEffect(() => {
    const h = () => setMobile(window.innerWidth <= MOBILE_MAX_WIDTH);
    window.addEventListener('resize', h);
    return () => window.removeEventListener('resize', h);
  }, []);
  return mobile;
}

const SHORTCUT_RUN: Record<ShortcutAction, () => void> = {
  alertPause: () => api.togglePause('alert'),
  alertSkip: () => api.skip('alert'),
  drawingPause: () => api.togglePause('drawing'),
  drawingSkip: () => api.skip('drawing'),
  drawPause: () => api.togglePause('draw'),
  drawSkip: () => api.skip('draw'),
  videoAutoplay: () => api.setVideo({ autoplay: !dataStore.get().video.autoplay }),
  videoAudioOnly: () => api.setVideo({ audioOnly: !dataStore.get().video.audioOnly }),
};

export default function App() {
  useTheme();
  const mobile = useIsMobile();
  const phase = useData((d) => d.session.phase);
  const showAd = useData((d) => d.session.showAd);

  // 설치형: 독립창 목록 동기화 + 전역 단축키 실행
  useEffect(() => {
    if (!desktop || detachedWidgetId || isWallpaperWindow) return;
    desktop.widgets.list().then((list) => uiStore.set({ detached: list }));
    const offChanged = desktop.widgets.onChanged((list) => uiStore.set({ detached: list }));
    const offShortcut = desktop.onShortcut((action) => SHORTCUT_RUN[action as ShortcutAction]?.());
    desktop.setShortcuts(settingsStore.get().shortcuts);
    // 투네이션 실시간 후원 수신: 상태·후원을 공유 상태로 넣는다
    const offLiveStatus = desktop.toonation.onStatus(api.setLiveStatus);
    const offLiveDonation = desktop.toonation.onDonation(api.ingestLive);
    return () => {
      offChanged();
      offShortcut();
      offLiveStatus();
      offLiveDonation();
    };
  }, []);

  // 웹: 분리한 위젯 창에서 [메인 창으로 되돌리기]를 받는다
  useEffect(() => {
    if (desktop || detachedWidgetId || isWallpaperWindow) return;
    return listenWebWindows();
  }, []);

  // 로그아웃·강제 로그아웃으로 진입 화면에 가면 열려 있던 설정·프리셋 창을 닫는다 (다시 로그인했을 때 저절로 다시 뜨지 않게)
  useEffect(() => {
    if (phase !== 'ready') uiStore.set({ settingsOpen: false, presetsOpen: false });
  }, [phase]);

  // 저장된 알림창 키가 있으면 로그인 후 자동 연결
  useEffect(() => {
    if (!desktop || detachedWidgetId || isWallpaperWindow || phase !== 'ready' || dataSource === 'server') return;
    const key = settingsStore.get().liveAlertbox;
    if (key) void desktop.toonation.connect(key);
    return () => void desktop?.toonation.disconnect();
  }, [phase]);

  if (isWallpaperWindow) return <WallpaperWindow />;
  if (detachedWidgetId && detachedWidgetId in WIDGETS) return <DetachedWidget id={detachedWidgetId as WidgetId} />;
  if (phase !== 'ready') {
    return (
      <>
        {phase === 'splash' && <Splash />}
        {phase === 'login' && <Login />}
        {phase === 'accounts' && <Accounts />}
        {phase === 'maintenance' && <Maintenance />}
        {phase === 'update' && <Update />}
        {phase === 'expired' && <Expired />}
        {phase === 'suspended' && <Suspended />}
        <EntryBar />
        <UpdatePrompt />
        <Toasts />
      </>
    );
  }

  return (
    <>
      {mobile ? <MobileApp /> : <PcRemote />}
      {showAd && <AdPopup />}
      <StartupPopups adOpen={showAd} />
      <UpdatePrompt />
      <Toasts />
    </>
  );
}

/** PC 리모컨 (설치형 + PC 웹 공용). 웹은 창 분리·압정·단축키만 빠진다 (p6, p86). */
function PcRemote() {
  const pinned = useStore(settingsStore, (s) => s.dockPinned);
  const { settingsOpen, presetsOpen } = useStore(uiStore, (s) => s);
  return (
    // 리모컨 전체 최소 크기: 그 이하로 줄이면 스크롤 (p9). 설치형 창 최소 너비(400px, 모바일 화면 정도)와 맞춘다.
    <div className="h-full w-full overflow-auto">
      <div className="h-full min-w-[400px] min-h-[560px] flex flex-col pt-2 px-1.5 bg-canvas text-text">
        <TitleBar />
        <main className="relative flex-1 min-h-0">
          <Canvas bottomInset={pinned ? DOCK_HEIGHT + 8 : 0} />
        </main>
      </div>
      <Dock />
      <PresetsButton />
      {presetsOpen && <PresetsPanel />}
      {settingsOpen && <SettingsModal onClose={() => uiStore.set({ settingsOpen: false })} />}
    </div>
  );
}
