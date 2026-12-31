// PC 리모컨 캔버스: 위젯들이 빈틈·겹침 없이 화면을 나눠 갖는 곳 (기획서 p18~27).
//
// 배치(Tiles)는 layoutStore에 { 위젯 id: 0~1 비율 사각형 }으로 저장되고, 계산은 모두 layout/의 순수 함수가 한다.
//   - layout/grid.ts      분할·교환·가장자리 삽입·닫기 같은 배치 연산
//   - layout/splitTree.ts 경계를 끌 때의 "유기적 리사이즈"(이웃을 연쇄로 밀어내기)
// 이 파일은 그 계산을 포인터 조작에 연결한다.
//   1) 위젯 이동: 제목줄을 끌면 도킹 인디케이터(위젯 가운데 5방향)·엣지 인디케이터(캔버스 4변)가 뜨고, 놓은 곳에 배치한다.
//      어디에 놓였는지는 인디케이터 요소의 data-drop 속성(JSON)을 elementsFromPoint로 읽어 알아낸다 (readDrop).
//   2) 창 분리: 캔버스 밖으로 끌어 놓으면 설치형은 독립창(desktop.widgets.detach), 웹은 팝업 창(webWindows.ts).
//   3) 크기 조절: 위젯 테두리 손잡이를 끌면 organicResize로 이웃과 함께 크기가 바뀐다.
//   4) 위젯 추가: Dock에서 고른 위젯(uiStore.placing)이 가운데 떠 있고, 제목줄을 끌어 인디케이터에 놓는다.
//
// 포인터 캡처(setPointerCapture): 끄는 동안 포인터가 손잡이 밖·창 밖으로 나가도 그 요소가 계속 이벤트를 받게 한다.
// 그래서 pointermove/up을 window가 아니라 잡은 요소에 붙인다. 캡처를 잃으면 버튼이 눌려 있는 동안은 다시 잡고(keepCapture), 아니면 끌기를 끝낸다.
import {
  ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon, PanelBottomIcon, PanelLeftIcon, PanelRightIcon,
  PanelTopIcon, SwapIcon,
} from '../components/icons';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, layoutStore } from '../state/app';
import { uiStore } from '../state/ui';
import { useStore } from '../state/store';
import { insertAtEdge, isValidLayout, moveToEdge, previewRect, removeTile, resizableEdges, swapTiles, type MinSize } from '../layout/grid';
import { dockInto, organicResize } from '../layout/splitTree';
import { desktop } from '../platform';
import type { CanvasEdge, DockDirection, DropTarget, Rect, Tiles, WidgetId } from '../types';
import { PANEL_MIN_RATIO, WIDGETS, WIDGET_MIN, isFixedWidget } from '../widgets/meta';
import { WIDGET_COMPONENTS } from '../widgets/registry';
import { WidgetFrame } from './WidgetFrame';
import { canWebDetach, openWidgetWindow } from './webWindows';

const GAP = 8; // 위젯 사이 간격(px). 사각형마다 사방으로 GAP/2씩 줄여 그린다
/** 추가 중인 위젯(가운데 떠 있는 창) 크기 */
const FLOAT_W = 360;
const FLOAT_H = 300;
const POPUP_BLOCKED = '팝업이 차단되어 창을 열 수 없습니다. 주소창의 팝업 차단 아이콘에서 허용해 주세요.';

/** 끄는 위젯이 어디서 왔는지: 캔버스 위젯 · Dock에서 추가 중인 위젯 · (설치형) 메인 창으로 끌어온 독립창 */
type Source = 'tile' | 'placing' | 'external';
interface Drag {
  id: WidgetId;
  source: Source;
  /** 포인터 위치 (캔버스 기준 px) */
  x: number;
  y: number;
  /** 잡은 지점 오프셋 */
  ox: number;
  oy: number;
  w: number;
  h: number;
  outside: boolean;
}

/** 포인터 아래의 인디케이터(data-drop)를 찾아 놓을 자리를 읽는다. 없으면 null */
function readDrop(clientX: number, clientY: number): DropTarget | null {
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    const raw = (el as HTMLElement).dataset?.drop;
    if (raw) return JSON.parse(raw) as DropTarget;
  }
  return null;
}

/** 포인터가 창(뷰포트) 밖에 있는지 — 밖에서 놓으면 창 분리 */
const isOutsideWindow = (ev: PointerEvent) => ev.clientX < 0 || ev.clientY < 0 || ev.clientX > window.innerWidth || ev.clientY > window.innerHeight;

/**
 * 포인터 캡처를 잃었을 때: 마우스 버튼이 아직 눌려 있고 요소가 화면에 있으면 다시 잡고 끌기를 계속한다.
 * (Windows 설치형에서는 창 밖으로 끌어내거나 창이 움직이는 동안 캡처가 풀리기도 한다 — 그때 끌기를 끝내면 분리·자석이 안 된다)
 * 다시 잡을 수 없으면(버튼을 뗐거나 요소가 사라짐) onEnd로 끝낸다.
 */
function keepCapture(el: HTMLElement, pointerId: number, ev: PointerEvent, onEnd: () => void) {
  if (ev.buttons & 1 && el.isConnected) {
    try {
      el.setPointerCapture(pointerId);
      return;
    } catch {
      /* 다시 잡을 수 없으면 끝낸다 */
    }
  }
  onEnd();
}

export function Canvas({ bottomInset }: { bottomInset: number }) {
  const tiles = useStore(layoutStore, (s) => s.tiles);
  const placing = useStore(uiStore, (s) => s.placing);
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1, h: 1 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  /** 리사이즈 중에는 애니메이션 없이 포인터를 바로 따라가게 하고, 커서를 화면 전체에 유지한다 */
  const [resizing, setResizing] = useState<'col' | 'row' | null>(null);

  useLayoutEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.max(1, e.contentRect.width), h: Math.max(1, e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 위젯 최소 크기(px)를 지금 캔버스 크기에 대한 비율로 바꿔 배치 계산에 넘긴다
  const min: MinSize = useCallback(() => ({ w: WIDGET_MIN.width / size.w, h: WIDGET_MIN.height / size.h }), [size]);

  // 계산이 겹치거나 캔버스를 벗어난 배치를 만들면 적용·저장하지 않는다 (아주 작은 창 등 극단적인 경우 대비)
  const setTiles = (next: Tiles) => {
    if (isValidLayout(next)) layoutStore.set({ tiles: next });
  };

  /** 드롭 적용. 최소 크기를 못 지키면 배치하지 않는다 (p18 최소 사이즈 보호). */
  const place = useCallback(
    (id: WidgetId, d: DropTarget, source: Source): boolean => {
      const current = layoutStore.get().tiles;
      let next: Tiles | null = null;
      if (d.kind === 'edge') next = source === 'tile' ? moveToEdge(current, id, d.edge, min) : insertAtEdge(current, id, d.edge, min);
      else if (d.dir === 'center') next = source === 'tile' ? swapTiles(current, id, d.target) : null;
      else if (source === 'tile') next = d.target === id ? null : dockInto(removeTile(current, id), d.target, id, d.dir, min, PANEL_MIN_RATIO);
      else next = dockInto(current, d.target, id, d.dir, min, PANEL_MIN_RATIO);
      if (!next) {
        api.toast('공간이 부족하여 이 위치에 배치할 수 없습니다.', 'error');
        return false;
      }
      setTiles(next);
      return true;
    },
    [min],
  );

  // ESC: 위젯 추가 취소
  useEffect(() => {
    if (!placing) return;
    // 끌던 중에 취소하면 끌기 상태도 함께 지운다 (추가 중인 위젯이 사라지며 포인터 캡처·pointerup을 잃기 때문)
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      uiStore.set({ placing: null, dragging: false });
      setDrag(null);
      setDrop(null);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [placing]);

  // 설치형: 독립창을 메인 창으로 끌어오기 (p19 드레그 인)
  useEffect(() => {
    if (!desktop) return;
    const offOver = desktop.widgets.onDragOver((p) => {
      if (!p) {
        setDrag((d) => (d?.source === 'external' ? null : d));
        setDrop(null);
        uiStore.set({ dragging: false });
        return;
      }
      const box = ref.current!.getBoundingClientRect();
      setDrag({ id: p.id, source: 'external', x: p.clientX - box.left, y: p.clientY - box.top, ox: 0, oy: 0, w: 0, h: 0, outside: false });
      setDrop(readDrop(p.clientX, p.clientY));
      uiStore.set({ dragging: true });
    });
    const offDrop = desktop.widgets.onDrop((p) => {
      const d = readDrop(p.clientX, p.clientY);
      if (d && !(d.kind === 'dock' && d.dir === 'center') && place(p.id, d, 'external')) desktop!.widgets.reattach(p.id);
      setDrag(null);
      setDrop(null);
      uiStore.set({ dragging: false });
    });
    return () => {
      offOver();
      offDrop();
    };
  }, [place]);

  /** 웹: 제목줄 [창 분리] 버튼. 위젯이 있던 자리 근처에 같은 크기로 팝업 창을 연다 */
  const detachByButton = (id: WidgetId, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const chromeTop = window.outerHeight - window.innerHeight;
    const ok = openWidgetWindow(id, { screenX: window.screenX + r.left, screenY: window.screenY + chromeTop + r.top, width: r.width, height: r.height });
    if (ok) setTiles(removeFrom(layoutStore.get().tiles, id));
    else api.toast(POPUP_BLOCKED, 'error', 4000);
  };

  /**
   * 위젯 제목줄 끌기 시작 (캔버스 안 위젯 이동 또는 추가 중인 위젯 배치).
   * 5px 넘게 움직여야 끌기로 본다 — 제목줄을 그냥 누른 것(클릭)과 구분하려고.
   */
  const startDrag = (e: React.PointerEvent, id: WidgetId, source: 'tile' | 'placing') => {
    if (e.button !== 0) return;
    const box = ref.current!.getBoundingClientRect();
    const frame = (e.currentTarget as HTMLElement).closest('[data-frame]')!.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    let active = false;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);

    const move = (ev: PointerEvent) => {
      if (!active && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;
      active = true;
      uiStore.set({ dragging: true });
      const outside = isOutsideWindow(ev);
      setDrag({ id, source, x: ev.clientX - box.left, y: ev.clientY - box.top, ox: start.x - frame.left, oy: start.y - frame.top, w: frame.width, h: frame.height, outside });
      setDrop(outside ? null : readDrop(ev.clientX, ev.clientY));
    };
    const cleanup = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', lost);
      target.removeEventListener('lostpointercapture', lost);
      uiStore.set({ dragging: false });
      setDrag(null);
      setDrop(null);
    };
    // 터치 제스처 등으로 끌기가 끊기면 아무것도 바꾸지 않고 끝낸다 (끊긴 좌표로 분리·배치하지 않게)
    const cancel = () => cleanup();
    const lost = (ev: PointerEvent) => keepCapture(target, e.pointerId, ev, cancel);
    const up = (ev: PointerEvent) => {
      cleanup();
      if (!active) return;
      const outside = isOutsideWindow(ev);
      // 설치형: 캔버스 밖으로 끌어내면 독립창으로 분리 (p19 드레그 아웃). 후원 리스트는 분리 불가.
      // 웹(브라우저·웹앱): 같은 동작을 브라우저 팝업 창으로 (webWindows.ts). 팝업이 막히면 그대로 둔다
      if (outside && !desktop && canWebDetach() && !isFixedWidget(id)) {
        const rect = { screenX: ev.screenX - (start.x - frame.left), screenY: ev.screenY - (start.y - frame.top), width: frame.width, height: frame.height };
        if (openWidgetWindow(id, rect)) {
          if (source === 'tile') setTiles(removeFrom(layoutStore.get().tiles, id));
          else uiStore.set({ placing: null });
        } else api.toast(POPUP_BLOCKED, 'error', 4000);
        return;
      }
      if (outside && desktop && !isFixedWidget(id)) {
        const meta = WIDGETS[id];
        if (source === 'tile') setTiles(removeFrom(layoutStore.get().tiles, id));
        else uiStore.set({ placing: null });
        desktop.widgets.detach(id, {
          screenX: Math.round(ev.screenX - (start.x - frame.left)),
          screenY: Math.round(ev.screenY - (start.y - frame.top)),
          width: Math.round(frame.width),
          height: Math.round(frame.height),
          title: meta.title,
        });
        return;
      }
      const d = readDrop(ev.clientX, ev.clientY);
      if (!d) return;
      // 추가 중인 위젯은 캔버스에 없던 위젯이라 '위치 교환'(가운데)은 할 수 없다
      if (source === 'placing' && d.kind === 'dock' && d.dir === 'center') return;
      if (place(id, d, source) && source === 'placing') uiStore.set({ placing: null });
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', lost);
    target.addEventListener('lostpointercapture', lost);
  };

  /**
   * 경계 리사이즈 — Ground Control 방식의 유기적 리사이즈 (layout/splitTree.ts).
   * 항상 드래그 시작 배치를 기준으로 계산하므로, 되돌리면 밀렸던 위젯도 원래 크기로 돌아온다.
   */
  const startResize = (e: React.PointerEvent, id: WidgetId, edge: CanvasEdge) => {
    e.preventDefault();
    e.stopPropagation();
    // 끌기 시작 시점의 배치. 움직일 때마다 여기서부터 다시 계산한다 (이전 결과에 누적하지 않음)
    const base = layoutStore.get().tiles;
    const sx = e.clientX;
    const sy = e.clientY;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    setResizing(edge === 'left' || edge === 'right' ? 'col' : 'row');
    const move = (ev: PointerEvent) => {
      const delta = edge === 'left' || edge === 'right' ? (ev.clientX - sx) / size.w : (ev.clientY - sy) / size.h;
      setTiles(organicResize(base, id, edge, delta, min, PANEL_MIN_RATIO));
    };
    const up = () => {
      setResizing(null);
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      target.removeEventListener('lostpointercapture', lost);
    };
    const lost = (ev: PointerEvent) => keepCapture(target, e.pointerId, ev, up);
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
    target.addEventListener('lostpointercapture', lost);
  };

  // 인디케이터는 끄는 중이거나 추가 중인 위젯이 있을 때만. 가운데(위치 교환)는 캔버스 위젯을 옮길 때만 쓸 수 있다
  const showIndicators = !!drag || !!placing;
  const indicatorSource: Source | null = drag?.source ?? (placing ? 'placing' : null);
  const preview = drop ? previewRect(tiles, drop) : null;
  /** 0~1 비율 사각형 → 화면 px 위치 (위젯 사이 간격만큼 안쪽으로) */
  const px = (r: Rect) => ({
    left: r.x * size.w + GAP / 2,
    top: r.y * size.h + GAP / 2,
    width: Math.max(0, r.w * size.w - GAP),
    height: Math.max(0, r.h * size.h - GAP),
  });

  return (
    <div className={`absolute inset-x-0 top-0 ${resizing === 'col' ? 'cursor-ew-resize select-none' : resizing === 'row' ? 'cursor-ns-resize select-none' : ''}`} style={{ bottom: bottomInset }}>
      <div ref={ref} className="absolute inset-x-0 top-1 bottom-0">
        {/* 그리는 순서는 위젯 이름순으로 고정한다. 크기 조절 계산이 배치 객체의 키 순서를 바꾸면(저장값·프리셋 순서 ≠ 배치 순서)
            React가 위젯 화면을 다시 정렬하며 DOM을 옮기고, 그때 손잡이가 포인터 캡처를 잃어 첫 드래그가 멈췄다 */}
        {(Object.entries(tiles) as [WidgetId, Rect][]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([id, r]) => {
          const Body = WIDGET_COMPONENTS[id];
          const edges = resizableEdges(r);
          const isDragged = drag?.id === id && drag.source === 'tile';
          return (
            <div key={id} data-frame className="absolute transition-[left,top,width,height] duration-200 ease-out" style={{ ...px(r), transitionDuration: drag || resizing || !size.w ? '0ms' : undefined }}>
              <WidgetFrame
                id={id}
                dimmed={isDragged}
                onHeaderPointerDown={(e) => startDrag(e, id, 'tile')}
                onClose={() => setTiles(removeFrom(layoutStore.get().tiles, id))}
                onDetach={!desktop && canWebDetach() && !isFixedWidget(id) ? (el) => detachByButton(id, el) : undefined}
              >
                <Body />
              </WidgetFrame>
              {!drag && (
                <>
                  {edges.top && <div className="absolute -top-1 inset-x-2 h-2 cursor-ns-resize z-10 touch-none" onPointerDown={(e) => startResize(e, id, 'top')} />}
                  {edges.bottom && <div className="absolute -bottom-1 inset-x-2 h-2 cursor-ns-resize z-10 touch-none" onPointerDown={(e) => startResize(e, id, 'bottom')} />}
                  {edges.left && <div className="absolute -left-1 inset-y-2 w-2 cursor-ew-resize z-10 touch-none" onPointerDown={(e) => startResize(e, id, 'left')} />}
                  {edges.right && <div className="absolute -right-1 inset-y-2 w-2 cursor-ew-resize z-10 touch-none" onPointerDown={(e) => startResize(e, id, 'right')} />}
                </>
              )}
              {showIndicators && !isDragged && (
                <DockIndicator target={id} active={drop?.kind === 'dock' && drop.target === id ? drop.dir : null} centerDisabled={indicatorSource !== 'tile'} />
              )}
            </div>
          );
        })}

        {preview && <div className="absolute pointer-events-none rounded-widget bg-live/20 border-2 border-live z-30 transition-all duration-150" style={px(preview)} />}

        {showIndicators && <EdgeIndicators active={drop?.kind === 'edge' ? drop.edge : null} />}

        {/* 추가 중인 위젯: 중앙에 같은 크기로 떠 있고 크기 조절 불가, 그림자 효과 (p21 ①) */}
        {/* 드래그 중에도 언마운트하지 않는다: 헤더가 포인터 캡처를 쥐고 있어야 드롭(pointerup)을 받는다 */}
        {placing && (
          <div
            data-frame
            className={`absolute z-40 ${drag?.source === 'placing' ? 'opacity-0 pointer-events-none' : ''}`}
            style={{ left: (size.w - FLOAT_W) / 2, top: (size.h - FLOAT_H) / 2, width: FLOAT_W, height: FLOAT_H }}
          >
            <WidgetFrame id={placing} floating onHeaderPointerDown={(e) => startDrag(e, placing, 'placing')} onClose={() => uiStore.set({ placing: null })}>
              <FloatingBody id={placing} />
            </WidgetFrame>
          </div>
        )}

        {/* 드래그 중인 위젯: 반투명으로 포인터를 따라다닌다 */}
        {drag && drag.source !== 'external' && (
          <div className="absolute z-50 pointer-events-none opacity-60" style={{ left: drag.x - drag.ox, top: drag.y - drag.oy, width: drag.w, height: drag.h }}>
            <WidgetFrame id={drag.id} floating>
              <div className="h-full flex items-center justify-center text-caption text-text-tertiary">{drag.outside && (desktop || canWebDetach()) && !isFixedWidget(drag.id) ? '놓으면 새 창으로 분리됩니다' : '원하는 위치의 인디케이터에 놓아 주세요'}</div>
            </WidgetFrame>
          </div>
        )}
      </div>
      {placing && !drag && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-control bg-brand text-text-on-brand text-caption font-semibold shadow-float pointer-events-none whitespace-nowrap">
          위젯 헤더를 끌어 도킹 인디케이터 위에 놓아 주세요 (ESC: 취소)
        </div>
      )}
    </div>
  );
}

/** 추가 중인 위젯의 본문 (id가 바뀌면 그 위젯 화면으로 바뀐다) */
const FloatingBody = ({ id }: { id: WidgetId }) => {
  const Body = WIDGET_COMPONENTS[id];
  return <Body />;
};

/** 후원 리스트는 캔버스에서 닫히지 않는다 (p38 ※). */
function removeFrom(tiles: Tiles, id: WidgetId): Tiles {
  return isFixedWidget(id) ? tiles : removeTile(tiles, id);
}

const DIRS: { dir: Exclude<DockDirection, 'center'>; Icon: typeof ChevronUpIcon; cls: string }[] = [
  { dir: 'top', Icon: ChevronUpIcon, cls: 'left-1/2 -translate-x-1/2 top-0' },
  { dir: 'bottom', Icon: ChevronDownIcon, cls: 'left-1/2 -translate-x-1/2 bottom-0' },
  { dir: 'left', Icon: ChevronLeftIcon, cls: 'top-1/2 -translate-y-1/2 left-0' },
  { dir: 'right', Icon: ChevronRightIcon, cls: 'top-1/2 -translate-y-1/2 right-0' },
];

/** 도킹 인디케이터: 위젯 중앙의 5방향 버튼 (p11). 위젯 추가·드레그 인 때는 중앙(위치 교환) 비활성. */
function DockIndicator({ target, active, centerDisabled }: { target: WidgetId; active: DockDirection | null; centerDisabled: boolean }) {
  const btn = (on: boolean) => `absolute w-10 h-10 rounded-dock-item border flex items-center justify-center shadow-float transition-all ${on ? 'bg-brand border-brand text-text-on-brand scale-110' : 'bg-surface-raised border-line-strong text-text-secondary'}`;
  return (
    <div className="absolute inset-0 flex items-center justify-center z-20 pointer-events-none">
      <div className="relative w-[136px] h-[136px] pointer-events-auto">
        {DIRS.map(({ dir, Icon, cls }) => (
          <div key={dir} data-drop={JSON.stringify({ kind: 'dock', target, dir })} aria-label={`${dir} 분할`} className={`${btn(active === dir)} ${cls}`}>
            <Icon size={20} className="pointer-events-none" />
          </div>
        ))}
        <div
          data-drop={centerDisabled ? undefined : JSON.stringify({ kind: 'dock', target, dir: 'center' })}
          aria-label="위치 교환"
          className={`${btn(active === 'center')} left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 ${centerDisabled ? 'opacity-30' : ''}`}
        >
          <SwapIcon size={20} className="pointer-events-none" />
        </div>
      </div>
    </div>
  );
}

/** 엣지 인디케이터: 캔버스 상하좌우 4곳 (p11) */
function EdgeIndicators({ active }: { active: CanvasEdge | null }) {
  const items: { edge: CanvasEdge; Icon: typeof PanelTopIcon; cls: string }[] = [
    { edge: 'top', Icon: PanelTopIcon, cls: 'top-2 left-1/2 -translate-x-1/2' },
    { edge: 'bottom', Icon: PanelBottomIcon, cls: 'bottom-2 left-1/2 -translate-x-1/2' },
    { edge: 'left', Icon: PanelLeftIcon, cls: 'left-2 top-1/2 -translate-y-1/2' },
    { edge: 'right', Icon: PanelRightIcon, cls: 'right-2 top-1/2 -translate-y-1/2' },
  ];
  return (
    <>
      {items.map(({ edge, Icon, cls }) => (
        <div
          key={edge}
          data-drop={JSON.stringify({ kind: 'edge', edge })}
          aria-label={`캔버스 ${edge} 가장자리에 삽입`}
          className={`absolute z-40 w-11 h-11 rounded-dock-item border-2 flex items-center justify-center shadow-float ${cls} ${active === edge ? 'bg-brand border-brand text-text-on-brand' : 'bg-surface-raised border-live text-link'}`}
        >
          <Icon size={20} className="pointer-events-none" />
        </div>
      ))}
    </>
  );
}
