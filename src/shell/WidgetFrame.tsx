// 위젯 공통 틀: 제목줄(제목·닫기·압정·창 분리 버튼) + 본문. 캔버스·분리 창에서 모든 위젯을 이 틀로 감싼다.
// 모바일 화면은 이 틀 없이 본문만 전체 화면으로 그린다 (그래서 WidgetHeader가 틀 밖일 때를 따로 처리한다).
import { CloseIcon, DetachIcon, PinIcon, UndoIcon } from '../components/icons';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../lib/i18n';
import type { WidgetId } from '../types';
import { WIDGETS, isFixedWidget } from '../widgets/meta';
import { IconButton, Tooltip } from '../components/ui';
import { WidgetErrorBoundary } from '../components/ErrorBoundary';
import { useStore } from '../state/store';
import { uiStore } from '../state/ui';
import { FOCUS_MS } from './focusWidget';

/**
 * 위젯 제목줄 안에 위젯이 자기 조작(탭·필터 등)을 놓을 자리.
 * 틀(WidgetFrame)이 제목줄에 빈 div를 만들고 그 요소를 Context로 내려 주면, 본문 쪽 WidgetHeader가 createPortal로 그곳에 그린다.
 * 그래서 위젯은 자기 상태(어느 탭인지 등)를 본문 컴포넌트 안에 둔 채로 제목줄에 버튼을 놓을 수 있다.
 * 값: 제목줄 안의 div / null = 위젯 틀 밖(모바일 전체 화면 등) / 'pending' = 틀이 처음 그려져 div가 아직 없을 때 (곧 다시 그려진다)
 */
const HeaderSlot = createContext<HTMLElement | 'pending' | null>(null);

/**
 * 위젯 본문에서 제목줄로 내용을 올려 보낸다 (예: 후원 리스트의 탭·필터·정렬).
 * 위젯 틀 밖에서 쓰이면(모바일) 본문 맨 위에 같은 모양의 줄로 그린다.
 */
export function WidgetHeader({ children }: { children: ReactNode }) {
  const slot = useContext(HeaderSlot);
  if (slot === 'pending') return null;
  if (slot) return createPortal(children, slot);
  return <div className="h-[44px] shrink-0 flex items-stretch gap-2 px-2 border-b border-line">{children}</div>;
}

/** 제목줄 안의 조작 요소(탭·버튼·입력)를 누른 경우에만 위젯 드래그가 시작되지 않게 한다 */
const stopOnControl = (e: React.PointerEvent) => {
  if ((e.target as HTMLElement).closest('button, a, input, select, textarea, label, [role="tab"]')) e.stopPropagation();
};

/**
 * 위젯 공통 틀 (토큰 문서 §5): surface 바탕, 1px line 테두리, radius-widget.
 * 제목줄 44px은 surface-head 띠(본문과 다른 색) + 아래 1px line, 제목 왼쪽, 조작 버튼(압정·닫기)은 오른쪽 text-tertiary 아이콘.
 * 압정은 분리된 창에서만, 닫기는 후원 리스트를 제외한 위젯에만 있다 (p28, p38).
 */
export function WidgetFrame({
  id,
  children,
  onHeaderPointerDown,
  onClose,
  pinned,
  onTogglePin,
  floating,
  dimmed,
  showIcon,
  onDetach,
  onReattach,
}: {
  id: WidgetId;
  children: ReactNode;
  onHeaderPointerDown?: (e: React.PointerEvent) => void;
  onClose?: () => void;
  /** 분리 창 압정(항상 위) 상태와 전환. onTogglePin이 있을 때만 버튼이 보인다 */
  pinned?: boolean;
  onTogglePin?: () => void;
  /** 떠 있는 위젯(추가 중·끄는 중): 파란 테두리 + 그림자 */
  floating?: boolean;
  /** 캔버스에서 끌려 나가는 중인 원래 자리 (흐리게) */
  dimmed?: boolean;
  /** 분리 창: 제목 앞에 Dock의 켜진 아이콘을 보인다. 창이 여럿일 때 어느 위젯인지 바로 알아보게 (2.17.13) */
  showIcon?: boolean;
  /** 웹: [창 분리] 버튼 (설치형은 제목줄을 끌어내서 분리한다). 위젯 틀 요소를 넘긴다 */
  onDetach?: (frame: HTMLElement) => void;
  /** 웹 분리 창: [메인 창으로 되돌리기] 버튼 */
  onReattach?: () => void;
}) {
  const t = useT();
  const meta = WIDGETS[id];
  const WidgetIcon = meta.icon;
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  // 다른 위젯이 이 위젯을 가리키면(focusWidget) 잠깐 테두리를 강조한다
  const focusAt = useStore(uiStore, (s) => (s.focus?.id === id ? s.focus.at : 0));
  const [lit, setLit] = useState(false);
  useEffect(() => {
    if (!focusAt) return;
    setLit(true);
    const timer = setTimeout(() => setLit(false), FOCUS_MS);
    return () => clearTimeout(timer);
  }, [focusAt]);
  return (
    <section
      aria-label={t(meta.title)}
      className={`h-full flex flex-col overflow-hidden rounded-widget bg-surface border text-text transition-shadow ${
        floating || lit ? 'border-live shadow-float' : 'border-line'
      } ${lit ? 'ring-2 ring-live/50' : ''} ${dimmed ? 'opacity-40' : ''}`}
    >
      <header
        onPointerDown={onHeaderPointerDown}
        className={`h-[44px] shrink-0 flex items-stretch gap-3 pl-[14px] pr-2 bg-surface-head border-b border-line select-none ${onHeaderPointerDown ? 'cursor-grab active:cursor-grabbing' : ''}`}
      >
        {/* 제목이 먼저 자리를 갖고(한 줄 말줄임), 제목줄 조작은 남는 폭 안에서 줄어든다 */}
        {showIcon && (
          <span className="self-center shrink-0 w-[26px] h-[26px] !rounded-[8px] icon-tile -ml-1 -mr-1">
            <WidgetIcon size={17} />
          </span>
        )}
        <h2 className="self-center shrink-0 max-w-[60%] text-title-widget truncate">{t(meta.title)}</h2>
        {/* 빈 곳은 제목줄과 같이 끌어서 이동, 탭·버튼을 누를 때만 드래그를 막는다 */}
        <div ref={setSlot} className="flex-1 min-w-0 overflow-hidden flex items-stretch gap-2" onPointerDown={stopOnControl} />
        <div className="self-center flex items-center gap-0.5 app-no-drag" onPointerDown={(e) => e.stopPropagation()}>
          {onReattach && (
            <Tooltip label="메인 창으로 되돌리기" side="bottom">
              <IconButton label="메인 창으로 되돌리기" onClick={onReattach}>
                <UndoIcon size={16} />
              </IconButton>
            </Tooltip>
          )}
          {onDetach && (
            <Tooltip label="창 분리" side="bottom">
              <IconButton label="창 분리" onClick={(e) => onDetach((e.currentTarget as HTMLElement).closest('section')!)}>
                <DetachIcon size={17} />
              </IconButton>
            </Tooltip>
          )}
          {onTogglePin && !isFixedWidget(id) && (
            <Tooltip label={t('압정')} side="bottom">
              <IconButton label={t('압정')} aria-pressed={pinned} active={pinned} onClick={onTogglePin}>
                <PinIcon size={17} />
              </IconButton>
            </Tooltip>
          )}
          {onClose && !isFixedWidget(id) && (
            <Tooltip label={t('위젯 닫기')} side="bottom">
              <IconButton label={t('위젯 닫기')} onClick={onClose}>
                <CloseIcon size={15} />
              </IconButton>
            </Tooltip>
          )}
        </div>
      </header>
      <div className="flex-1 min-h-0 overflow-auto">
        <HeaderSlot.Provider value={slot ?? 'pending'}>
          <WidgetErrorBoundary name={id}>{children}</WidgetErrorBoundary>
        </HeaderSlot.Provider>
      </div>
    </section>
  );
}
