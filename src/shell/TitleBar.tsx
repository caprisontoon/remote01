import { Bell, Copy, Minus, Pin, Radio, Settings, Square, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import { api } from '../state/app';
import { uiStore } from '../state/ui';
import { relativeTime } from '../lib/donation';
import { NARROW_WIDTH, useData, useNow, useOutsideClick, useViewportWidth } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { desktop, openUrl } from '../platform';
import { Badge, Tooltip } from '../components/ui';
import { Logo, Symbol } from '../components/Brand';
import { createStore, useStore } from '../state/store';
import { studioStore } from '../studio/studioStore';

export const TITLEBAR_HEIGHT = 44;

/** 상단 바 아이콘 버튼: 36×36 사각(radius-control) + 1px line */
const barButton = 'w-9 h-9 rounded-control border border-line flex items-center justify-center text-text-secondary hover:text-text hover:bg-surface-raised transition-colors';

/** 창 버튼: 테두리 없이 hover 때만 바탕 */
const captionButton = 'w-[42px] h-9 rounded-control flex items-center justify-center text-text-secondary hover:text-text hover:bg-surface-raised transition-colors';

/** 상단 바: 투네이션 BI · 공지 · 알림 · 설정 · (설치형) 압정/창 버튼 (p9, p13) */
export function TitleBar() {
  const t = useT();
  const notice = useData((d) => d.notice);
  // 좁은 창(모바일 화면 정도): 로고는 심볼만, 공지는 "공지" 태그만(눌러서 공지 열기), 버튼 간격·창 버튼 폭을 줄인다
  const narrow = useViewportWidth() < NARROW_WIDTH;
  return (
    // 설치형: 상단 바 전체가 창 끌기 영역(app-drag)이고 버튼만 제외(app-no-drag). 위쪽 8px 여백까지 끌기 영역에 넣는다
    <header className={`relative z-titlebar shrink-0 flex items-center ${narrow ? 'gap-1.5' : 'gap-2.5'} px-1.5 ${desktop ? 'app-drag -mt-2 pt-2 h-[52px]' : 'h-[44px]'}`}>
      <button className="app-no-drag shrink-0" aria-label="투네이션 홈페이지 새 창" onClick={() => openUrl('https://toon.at')}>
        {narrow ? <Symbol height={18} /> : <Logo height={20} />}
      </button>
      <button
        onClick={() => notice.url && openUrl(notice.url)}
        title={narrow ? notice.text : undefined}
        aria-label={narrow ? `${t('공지')}: ${notice.text}` : undefined}
        className={`app-no-drag min-w-0 h-8 rounded-dock-item flex items-center gap-2.5 text-left bg-brand-tint border border-brand-tint-line text-text font-medium ${narrow ? 'shrink-0 px-1.5' : desktop ? 'px-3 flex-[0_1_560px]' : 'px-3 flex-1'}`}
      >
        <span className="shrink-0 px-1.5 py-0.5 rounded-tag bg-brand text-text-on-brand text-micro font-bold">{t('공지')}</span>
        {!narrow && <span className="truncate">{notice.text}</span>}
      </button>
      {/* 창 끌기 손잡이: 공지 바가 폭을 다 차지하지 않게 하고, 그 사이에 항상 남는 빈 영역(최소 96px)에 점무늬를 그려 잡는 곳임을 보인다 */}
      {desktop && (
        <div aria-hidden title="끌어서 창 이동 · 두 번 클릭하면 최대화" className={`flex-1 self-stretch flex items-center justify-center ${narrow ? 'min-w-[40px]' : 'min-w-[96px]'}`}>
          <span className={`drag-grip h-2.5 ${narrow ? 'w-6' : 'w-14'}`} />
        </div>
      )}
      <LiveBadge />
      <div className={`app-no-drag flex items-center ${narrow ? 'gap-1' : 'gap-1.5'}`}>
        {/* 방송 스튜디오 (목업): 투네이션 전용 방송 프로그램 + AI 방송 에이전트 */}
        {!narrow && <StudioButton />}
        <AlarmButton />
        <Tooltip label={t('설정')} side="bottom">
          <button aria-label={t('설정')} onClick={() => uiStore.set({ settingsOpen: true })} className={barButton}>
            <Settings size={17} />
          </button>
        </Tooltip>
        {desktop && (
          <>
            {!narrow && <span className="w-px h-5 bg-line mx-0.5" />}
            <WindowControls narrow={narrow} />
          </>
        )}
      </div>
    </header>
  );
}

/** 알림 (p13 ②): 안 읽은 알림 수, 클릭 시 고객센터 링크 새 창 + 읽음 처리, 모두 읽음 */
/** 창 상태(압정·최대화): PC 화면과 좁은 창(모바일 화면)이 바뀌어도 같은 값을 쓴다 */
const winStore = createStore({ pinned: false, maximized: false });

/** 설치형 창 버튼: 압정(항상 맨 앞) + 최소화·최대화·닫기 (테두리 없는 Windows 기본 형태) */
export function WindowControls({ narrow = false }: { narrow?: boolean }) {
  const { pinned, maximized } = useStore(winStore, (s) => s);
  if (!desktop) return null;
  const caption = narrow ? captionButton.replace('w-[42px]', 'w-8') : captionButton;
  return (
    <div className={`app-no-drag flex items-center ${narrow ? 'gap-1' : 'gap-1.5'}`}>
      <Tooltip label="항상 맨 앞에" side="bottom">
        <button aria-label="압정" aria-pressed={pinned} onClick={() => { desktop!.window.setPinned(!pinned); winStore.set({ pinned: !pinned }); }} className={pinned ? `${barButton} !bg-brand-tint !text-link` : barButton}>
          <Pin size={15} className={pinned ? 'fill-current' : ''} />
        </button>
      </Tooltip>
      <div className={`flex items-center ${narrow ? '' : 'ml-1'}`}>
        <button aria-label="최소화" onClick={desktop.window.minimize} className={caption}><Minus size={16} /></button>
        <button aria-label="최대화" onClick={() => { desktop!.window.toggleMaximize(); winStore.set({ maximized: !maximized }); }} className={caption}>
          {maximized ? <Copy size={13} /> : <Square size={13} />}
        </button>
        <button aria-label="닫기" onClick={desktop.window.close} className={`${caption} hover:!bg-danger hover:!text-white`}><X size={16} /></button>
      </div>
    </div>
  );
}

export function AlarmButton({ align = 'right' }: { align?: 'right' | 'left' }) {
  const t = useT();
  const alarms = useData((d) => d.alarms);
  const now = useNow(60_000);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutsideClick<HTMLDivElement>(close, open);
  const unread = alarms.filter((a) => !a.read).length;
  const bell = (
    <button aria-label={t('알림')} aria-expanded={open} onClick={() => setOpen((v) => !v)} className={`relative ${barButton}`}>
      <Bell size={17} />
      <Badge count={unread} className="absolute -top-1.5 -right-1.5" />
    </button>
  );
  return (
    <div className="relative" ref={ref}>
      {/* 목록이 열려 있으면 툴팁을 띄우지 않는다 — [모두 읽음]을 가리지 않게 */}
      {open ? bell : <Tooltip label={t('알림')} side="bottom">{bell}</Tooltip>}
      {open && (
        <div className={`pop absolute ${align === 'right' ? 'right-0' : 'left-0'} top-11 w-80 max-w-[90vw] rounded-card bg-surface border border-line shadow-float overflow-hidden text-text`}>
          <div className="flex items-center justify-between px-4 h-11 border-b border-line">
            <span className="text-title-widget">{t('알림')}</span>
            <button onClick={api.readAllAlarms} className="text-body font-semibold text-link disabled:text-text-tertiary" disabled={unread === 0}>{t('모두 읽음')}</button>
          </div>
          <ul className="max-h-80 overflow-auto">
            {alarms.map((a) => (
              <li key={a.id} className="border-b border-line-subtle last:border-b-0">
                <button
                  onClick={() => { api.readAlarm(a.id); openUrl(a.url); }}
                  className={`w-full flex flex-col gap-0.5 px-4 py-2.5 text-left ${a.read ? 'bg-surface hover:bg-surface-sunken' : 'bg-brand-tint hover:brightness-110'}`}
                >
                  <span className={`text-body ${a.read ? 'text-text-secondary' : 'font-bold text-text'}`}>{a.title}</span>
                  <span className="text-caption text-text-tertiary">{relativeTime(a.createdAt, now)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** 투네이션 실시간 후원 수신 상태 (연결됐을 때만 표시) */
function LiveBadge() {
  const live = useData((d) => d.live);
  if (live.state === 'off') return null;
  const on = live.state === 'connected';
  // 버튼 모양 없이 점 + 글자 (방송 스튜디오 디자인 §3-11). 줄바꿈하지 않는다.
  return (
    <button onClick={() => uiStore.set({ settingsOpen: true })} title="설정 > 투네이션 연동" className="app-no-drag shrink-0 h-8 px-1.5 rounded-control flex items-center gap-1.5 text-caption font-semibold text-text-secondary whitespace-nowrap hover:text-text">
      <span className={`w-2 h-2 rounded-pill ${on ? 'bg-success' : live.state === 'error' ? 'bg-danger' : 'bg-warning blink'}`} />
      {on ? '실시간 연결' : live.state === 'error' ? '연결 오류' : '연결 중'}
    </button>
  );
}

/** 방송 스튜디오 진입 버튼: 평소 보조 버튼, 방송 중이면 LIVE 배지 + 방송 시간 */
function StudioButton() {
  const live = useStore(studioStore, (s) => s.live);
  const now = useNow();
  const open = () => uiStore.set({ studioOpen: true });
  if (live.state === 'live') {
    const sec = Math.max(0, Math.floor((now - live.since) / 1000));
    const t = [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map((n) => String(n).padStart(2, '0')).join(':');
    return (
      <button onClick={open} title="방송 스튜디오로 가기" className="shrink-0 h-8 pl-1 pr-2.5 rounded-control bg-danger-tint border border-danger-line flex items-center gap-1.5 text-caption font-bold text-text whitespace-nowrap hover:brightness-110">
        <span className="h-[22px] px-1.5 rounded-tag bg-danger-strong text-white text-[10px] font-extrabold flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-pill bg-white" /> LIVE
        </span>
        <span className="font-num font-semibold">{t}</span>
        스튜디오
      </button>
    );
  }
  return (
    <button onClick={open} className="shrink-0 h-8 px-2.5 rounded-control bg-surface-raised border border-line-strong flex items-center gap-1.5 text-caption font-bold text-text whitespace-nowrap transition-colors hover:bg-brand-tint hover:border-brand-bi hover:text-link focus-visible:bg-brand-tint focus-visible:border-brand-bi focus-visible:text-link outline-none">
      <Radio size={14} /> 방송 스튜디오
    </button>
  );
}
