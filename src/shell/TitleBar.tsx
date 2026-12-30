// PC 리모컨 상단 바 (p9, p13): 리모컨 아이콘 · 공지 · 실시간 연결 상태 · 알림(종) · 설정 · (설치형) 압정/창 버튼.
// 알림 버튼(AlarmButton)과 설치형 창 버튼(WindowControls)은 모바일 화면(MobileApp) 머리줄에서도 함께 쓴다.
// 데이터: 공지·알림·실시간 연결 상태는 dataStore(useData), 설정 열기는 uiStore. 창 조작은 platform.ts의 desktop.window.
import { Bell, Copy, Megaphone, Minus, Pin, Settings, Square, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import { api } from '../state/app';
import { uiStore } from '../state/ui';
import { relativeTime } from '../lib/donation';
import { ymd } from '../lib/format';
import { useData, useNow, useOutsideClick } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { desktop, openUrl } from '../platform';
import { Badge, Tooltip } from '../components/ui';
import { RemoconIcon } from '../components/Brand';
import { createStore, useStore } from '../state/store';

/** 상단 바 아이콘 버튼: 36×36 사각(radius-control) + 1px line */
const barButton = 'w-9 h-9 rounded-control border border-line flex items-center justify-center text-text-secondary hover:text-text hover:bg-surface-raised transition-colors';

/** 창 버튼: 테두리 없이 hover 때만 바탕 */
const captionButton = 'w-[42px] h-9 rounded-control flex items-center justify-center text-text-secondary hover:text-text hover:bg-surface-raised transition-colors';

/** 상단 바: 리모컨 아이콘 · 공지 · 알림 · 설정 · (설치형) 압정/창 버튼 (p9, p13) */
export function TitleBar() {
  const t = useT();
  const notice = useData((d) => d.notice);
  // 창 폭이 768px 이하면 이 상단 바 대신 모바일 화면(MobileApp)의 머리줄이 쓰이므로, 여기는 넓은 창 모양만 있다
  return (
    // 설치형: 상단 바 전체가 창 끌기 영역(app-drag)이고 버튼만 제외(app-no-drag). 위쪽 8px 여백까지 끌기 영역에 넣는다
    <header className={`relative z-titlebar shrink-0 flex items-center gap-2.5 px-1.5 ${desktop ? 'app-drag -mt-2 pt-2 h-[52px]' : 'h-[44px]'}`}>
      <button className="app-no-drag shrink-0" aria-label="투네이션 홈페이지 새 창" onClick={() => openUrl('https://toon.at')}>
        <RemoconIcon />
      </button>
      <button
        onClick={() => notice.url && openUrl(notice.url)}
        className={`app-no-drag min-w-0 h-8 rounded-dock-item flex items-center gap-2.5 text-left bg-brand-tint border border-brand-tint-line text-text font-medium px-3 ${desktop ? 'flex-[0_1_560px]' : 'flex-1'}`}
      >
        <span className="shrink-0 px-1.5 py-0.5 rounded-tag bg-brand text-text-on-brand text-micro font-bold">{t('공지')}</span>
        <span className="truncate">{notice.text}</span>
      </button>
      {/* 창 끌기 손잡이: 공지 바가 폭을 다 차지하지 않게 하고, 그 사이에 항상 남는 빈 영역(최소 96px)에 점무늬를 그려 잡는 곳임을 보인다 */}
      {desktop && (
        <div aria-hidden title="끌어서 창 이동 · 두 번 클릭하면 최대화" className="flex-1 self-stretch flex items-center justify-center min-w-[96px]">
          <span className="drag-grip h-2.5 w-14" />
        </div>
      )}
      <LiveBadge />
      <div className="app-no-drag flex items-center gap-1.5">
        <AlarmButton />
        <Tooltip label={t('설정')} side="bottom">
          <button aria-label={t('설정')} onClick={() => uiStore.set({ settingsOpen: true })} className={barButton}>
            <Settings size={17} />
          </button>
        </Tooltip>
        {desktop && (
          <>
            <span className="w-px h-5 bg-line mx-0.5" />
            <WindowControls />
          </>
        )}
      </div>
    </header>
  );
}

/**
 * 창 상태(압정·최대화). 컴포넌트 state가 아니라 작은 스토어에 둔다 —
 * 창 폭이 바뀌어 PC 상단 바 ↔ 모바일 머리줄이 서로 바뀌어도(컴포넌트가 새로 생겨도) 같은 값을 이어 쓰게.
 */
const winStore = createStore({ pinned: false, maximized: false });
// 최대화 상태는 설치형 창이 알려 주는 값을 따른다
if (desktop?.window.onMaximized) {
  void desktop.window.isMaximized?.().then((maximized) => winStore.set({ maximized }));
  desktop.window.onMaximized((maximized) => winStore.set({ maximized }));
}

/**
 * 설치형 창 버튼: 압정(항상 맨 앞) + 최소화·최대화·닫기 (테두리 없는 Windows 기본 형태). 웹에서는 그리지 않는다.
 * narrow: 모바일 화면 머리줄처럼 좁은 자리용 — 버튼 폭과 간격을 줄인다.
 */
export function WindowControls({ narrow = false, pin = true }: { narrow?: boolean; pin?: boolean }) {
  const { pinned, maximized } = useStore(winStore, (s) => s);
  if (!desktop) return null;
  const caption = narrow ? captionButton.replace('w-[42px]', 'w-8') : captionButton;
  return (
    <div className={`app-no-drag flex items-center ${narrow ? 'gap-1' : 'gap-1.5'}`}>
      {pin && <Tooltip label="항상 맨 앞에" side="bottom">
        <button aria-label="압정" aria-pressed={pinned} onClick={() => { desktop!.window.setPinned(!pinned); winStore.set({ pinned: !pinned }); }} className={pinned ? `${barButton} !bg-brand-tint !text-link` : barButton}>
          <Pin size={15} className={pinned ? 'fill-current' : ''} />
        </button>
      </Tooltip>}
      <div className={`flex items-center ${narrow ? '' : 'ml-1'}`}>
        <button aria-label="최소화" onClick={desktop.window.minimize} className={caption}><Minus size={16} /></button>
        <button aria-label="최대화" onClick={() => { desktop!.window.toggleMaximize(); if (!desktop!.window.onMaximized) winStore.set({ maximized: !maximized }); }} className={caption}>
          {maximized ? <Copy size={13} /> : <Square size={13} />}
        </button>
        <button aria-label="닫기" onClick={desktop.window.close} className={`${caption} hover:!bg-danger hover:!text-white`}><X size={16} /></button>
      </div>
    </div>
  );
}

/** 알림 (p13 ②): 안 읽은 알림 수, 클릭 시 고객센터 링크 새 창 + 읽음 처리, 모두 읽음 */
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
            <button onClick={() => api.readAllAlarms()} className="text-body font-semibold text-link disabled:text-text-tertiary" disabled={unread === 0}>{t('모두 읽음')}</button>
          </div>
          {/* 알림 목록 (p13 ②): 누르면 읽음 + 고객센터의 해당 글을 새 창으로 */}
          <ul className="max-h-80 overflow-auto">
            {alarms.length === 0 && <li className="px-4 py-8 text-center text-caption text-text-tertiary">{t('알림이 없습니다.')}</li>}
            {alarms.map((a) => {
              const settle = /^\s*\[정산\]/.test(a.title);
              return (
                <li key={a.id} className="border-b border-line-subtle last:border-b-0">
                  <button
                    onClick={() => {
                      api.readAlarm(a.id);
                      if (a.url) openUrl(a.url);
                    }}
                    className={`w-full flex items-start gap-3 px-4 py-2.5 text-left ${a.read ? 'bg-surface hover:bg-surface-sunken' : 'bg-brand-tint hover:brightness-110'}`}
                  >
                    <span aria-hidden className={`mt-0.5 shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-white ${settle ? 'bg-danger' : 'bg-brand'}`}>
                      {settle ? <span className="text-[0.8125rem] font-extrabold leading-none">C</span> : <Megaphone size={14} />}
                    </span>
                    <span className="min-w-0 flex flex-col gap-0.5">
                      <span className={`text-body line-clamp-2 ${a.read ? 'text-text-secondary' : 'font-bold text-text'}`}>{a.title}</span>
                      <span className="text-caption text-text-tertiary tabular-nums" title={relativeTime(a.createdAt, now)}>{a.createdAt ? ymd(a.createdAt) : ''}</span>
                    </span>
                  </button>
                </li>
              );
            })}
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

/**
 * 로그인 전 화면(스플래시·로그인·점검·업데이트 등)의 설치형 상단 띠: 창 끌기 + 최소화·최대화·닫기.
 * 진입 화면은 상단 바(TitleBar)가 없어 로그아웃 상태에서 창을 옮기거나 닫을 수 없었다 (2.17.7).
 * 진입 화면(z-entry)과 그 위 안내 창보다 위에 있어야 해서 z-entrybar를 쓴다. 웹에서는 그리지 않는다.
 */
export function EntryBar() {
  if (!desktop) return null;
  return (
    <div className="app-drag fixed top-0 inset-x-0 z-entrybar h-10 flex items-center justify-end pr-1.5">
      {/* 끌기 손잡이 점무늬: 가운데에 두어 잡는 곳임을 보인다 (상단 바와 같은 모양) */}
      <span aria-hidden className="absolute left-1/2 -translate-x-1/2 drag-grip h-2.5 w-14" />
      <WindowControls narrow pin={false} />
    </div>
  );
}
