import { Image, Pin } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, layoutStore, settingsStore } from '../state/app';
import { uiStore } from '../state/ui';
import { useStore } from '../state/store';
import { removeTile } from '../layout/grid';
import { mmss, useData, useNow, useViewportWidth } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { desktop, openWallpaperWindow } from '../platform';
import { closeWidgetWindow } from './webWindows';
import type { WidgetId } from '../types';
import { DOCK_ORDER, WIDGETS } from '../widgets/meta';
import { Badge, Tooltip } from '../components/ui';

export const DOCK_HEIGHT = 60;

/**
 * 켜짐/꺼짐을 색으로 대비시킨다.
 * 켜짐 = brand-tint 바탕 + 1px brand-tint-line + link(BI 블루 계열) 아이콘 + 아래 live 점,
 * 꺼짐 = 바탕 없음 + text-tertiary 아이콘 (hover 때만 surface-raised).
 */
const DOCK_ON = 'bg-brand-tint ring-1 ring-inset ring-brand-tint-line text-link';
const DOCK_OFF = 'text-text-tertiary hover:text-text hover:bg-surface-raised';

/**
 * 리모컨 Dock (p10).
 * 압정 on(기본): 하단에 고정. off: 숨어 있다가 마우스를 올리면 나타나고, 벗어나면 2.5초 뒤 숨는다.
 * 위젯 추가·이동 중에는 압정과 관계없이 숨긴다.
 */
export function Dock() {
  const t = useT();
  const pinned = useStore(settingsStore, (s) => s.dockPinned);
  const tiles = useStore(layoutStore, (s) => s.tiles);
  const { placing, dragging, detached } = useStore(uiStore, (s) => s);
  const pendingCount = useData((d) => d.pending.length);
  const paused = useData((d) => d.paused);
  const vote = useData((d) => d.vote);
  const crewLiveSince = useData((d) => d.crew.liveSince);
  const usageMaster = useData((d) => d.usageMaster);
  const adCount = useData((d) => d.ads.filter((a) => !a.playedAt).length);
  const now = useNow();
  // 압정 off: 실행하면 잠깐 보여 주고(어디 있는지 알 수 있게) 몇 초 뒤 숨는다
  const [hovered, setHovered] = useState(() => !settingsStore.get().dockPinned);
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const navRef = useRef<HTMLElement>(null);
  const over = useRef(false);
  const scheduleHide = (ms = 2500) => {
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      hideTimer.current = undefined;
      if (!over.current) setHovered(false);
    }, ms);
  };
  const show = () => {
    clearTimeout(hideTimer.current);
    hideTimer.current = undefined;
    setHovered(true);
  };

  const forcedHidden = !!placing || dragging;
  // Dock 전체 폭(약 650px)보다 창이 좁으면 가로 스크롤. 이때 위로 뜨는 툴팁은 잘리므로 브라우저 기본 툴팁(title)을 쓴다
  const scroll = useViewportWidth() < 680;
  const visible = !forcedHidden && (pinned || hovered);

  useEffect(() => {
    // 실행 직후 처음 보여 준 독을 3초 뒤 숨긴다 (그 사이 마우스를 올리면 그대로)
    if (hovered) scheduleHide(3000);
    return () => clearTimeout(hideTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 마우스가 독 바깥에서 움직이는데 독이 떠 있으면 숨긴다 (창 밖으로 빠르게 나가는 등 '벗어남'을 놓친 경우 대비)
  useEffect(() => {
    if (pinned || !hovered) return;
    const onMove = (e: PointerEvent) => {
      const inside = !!navRef.current?.contains(e.target as Node) || window.innerHeight - e.clientY <= 12;
      over.current = inside;
      if (!inside && !hideTimer.current) scheduleHide();
    };
    const onLeaveWindow = () => {
      over.current = false;
      scheduleHide();
    };
    document.addEventListener('pointermove', onMove);
    document.documentElement.addEventListener('mouseleave', onLeaveWindow);
    window.addEventListener('blur', onLeaveWindow);
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('mouseleave', onLeaveWindow);
      window.removeEventListener('blur', onLeaveWindow);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinned, hovered]);

  const isOn = (id: WidgetId) => !!tiles[id] || detached.some((d) => d.id === id) || placing === id;
  const toggle = (id: WidgetId) => {
    if (placing) return;
    if (tiles[id]) return layoutStore.set({ tiles: removeTile(tiles, id) });
    if (detached.some((d) => d.id === id)) return desktop ? desktop.widgets.close(id) : closeWidgetWindow(id);
    uiStore.set({ placing: id });
  };

  const anyPaused = paused.alert || paused.drawing || paused.draw;
  const voteLabel =
    vote.status === 'running' && vote.endsAt ? `진행 중 -${mmss(vote.endsAt - now)}` : vote.status === 'paused' ? '정지 중' : vote.status === 'reserved' ? `예약 대기 중${vote.reservedAt ? ` -${mmss(vote.reservedAt - now)}` : ''}` : null;

  // 크루 방송 중: 아이콘 아래 LIVE. 전체 후원이 꺼져 후원을 못 받는 동안은 주황 (위젯을 닫아도 상태가 보이게)
  const crewLabel = crewLiveSince ? `방송 중 ${mmss(now - crewLiveSince)}${usageMaster ? '' : ' · 후원 받기 중지됨'}` : null;
  // 상태 글자는 따로 번역해서 붙인다 (합친 문구는 사전에 없어 한국어로 남는다)
  const labelOf = (id: WidgetId, title: string) => (id === 'vote' && voteLabel ? `${title} · ${t(voteLabel)}` : id === 'crew' && crewLabel ? `${title} · ${t(crewLabel)}` : title);

  return (
    <>
      {/* 압정 off일 때 하단 가장자리에 마우스를 올리면 나타난다 */}
      {!pinned && !forcedHidden && <div className="fixed inset-x-0 bottom-0 h-3 z-dock" onMouseEnter={show} />}
      <nav
        ref={navRef}
        aria-label="리모컨 Dock"
        onMouseEnter={() => { over.current = true; show(); }}
        onMouseLeave={() => { over.current = false; scheduleHide(); }}
        className={`fixed left-1/2 -translate-x-1/2 bottom-2 z-dock max-w-[calc(100vw-16px)] transition-all duration-300 ${visible ? 'translate-y-0 opacity-100' : 'translate-y-[120%] opacity-0 pointer-events-none'}`}
      >
        <div className={`flex items-center gap-1 p-[6px] rounded-widget bg-surface border border-line shadow-float ${scroll ? 'overflow-x-auto [scrollbar-width:none]' : ''}`}>
          <Tooltip label={pinned ? 'Dock 고정 해제' : 'Dock 고정'}>
            <button aria-label="Dock 압정" title={scroll ? (pinned ? 'Dock 고정 해제' : 'Dock 고정') : undefined} aria-pressed={pinned} onClick={() => api.updateSettings({ dockPinned: !pinned })} className={`relative shrink-0 w-[44px] h-[44px] rounded-dock-item flex items-center justify-center ${pinned ? DOCK_ON : DOCK_OFF}`}>
              {/* 켜짐 표시는 위젯과 같은 규칙 (DOCK_ON + 아래 live 점) */}
              <Pin size={18} className={pinned ? 'fill-current' : ''} />
              {pinned && <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-pill bg-live" />}
            </button>
          </Tooltip>
          <Tooltip label={t('벽지')}>
            <button aria-label={t('벽지')} title={scroll ? t('벽지') : undefined} onClick={() => openWallpaperWindow()} className="shrink-0 w-[44px] h-[44px] rounded-dock-item flex items-center justify-center text-text-tertiary hover:text-text hover:bg-surface-raised">
              <Image size={18} />
            </button>
          </Tooltip>
          <span className="shrink-0 w-px h-[24px] bg-line mx-1" />
          {DOCK_ORDER.map((id) => {
            const meta = WIDGETS[id];
            const Icon = meta.icon;
            const on = isOn(id);
            const pausedQuick = id === 'quick' && anyPaused;
            const badge = id === 'pending' ? pendingCount : id === 'toneAd' ? adCount : 0;
            return (
              <Tooltip key={id} label={labelOf(id, t(meta.title))}>
                <button
                  aria-label={labelOf(id, t(meta.title))}
                  title={scroll ? labelOf(id, t(meta.title)) : undefined}
                  aria-pressed={on}
                  disabled={!!placing && placing !== id}
                  onClick={() => toggle(id)}
                  className={`relative shrink-0 w-[44px] h-[44px] rounded-dock-item flex items-center justify-center transition-colors disabled:opacity-30 ${
                    pausedQuick
                      ? 'bg-warning text-text-on-warning blink'
                      : on
                        ? DOCK_ON
                        : DOCK_OFF
                  }`}
                >
                  <Icon size={18} />
                  {/* 켜진 위젯 = 아래 4px live 점 */}
                  {on && !pausedQuick && <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-pill bg-live" />}
                  {badge > 0 && <Badge count={badge} className="absolute -top-1.5 -right-1.5" />}
                  {id === 'vote' && vote.status !== 'idle' && (
                    <span className={`absolute -bottom-1.5 left-1/2 -translate-x-1/2 px-1 rounded-tag text-[0.5rem] leading-3 font-bold ${vote.status === 'running' ? 'bg-brand text-text-on-brand' : vote.status === 'paused' ? 'bg-warning text-text-on-warning' : 'bg-line-strong text-text'}`}>
                      {vote.status === 'running' ? '진행' : vote.status === 'paused' ? '정지' : '예약'}
                    </span>
                  )}
                  {id === 'crew' && crewLiveSince && (
                    <span className={`absolute -bottom-1.5 left-1/2 -translate-x-1/2 px-1 rounded-tag text-[0.5rem] leading-3 font-bold ${usageMaster ? 'bg-danger text-white' : 'bg-warning text-text-on-warning'}`}>LIVE</span>
                  )}
                </button>
              </Tooltip>
            );
          })}
        </div>
      </nav>
    </>
  );
}
