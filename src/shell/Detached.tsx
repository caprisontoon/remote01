// 분리된 위젯 창 (#/widget/<id>). 위젯 하나만 틀에 넣어 창 가득 그린다.
// 이 창은 상태를 직접 갖지 않고 메인 창에서 받는다(state/app.ts의 follower) — 그래서 메인 창과 같은 데이터·테마가 보인다.
import { useStore } from '../state/store';
import { uiStore } from '../state/ui';
import { useData } from '../lib/hooks';
import { desktop } from '../platform';
import type { WidgetId } from '../types';
import { WIDGET_COMPONENTS } from '../widgets/registry';
import { WidgetFrame } from './WidgetFrame';
import { Toasts } from '../components/ui';
import { useEffect } from 'react';
import { WIDGETS } from '../widgets/meta';
import { requestReattach, startMagnet } from './webWindows';

/**
 * 독립창으로 분리된 위젯.
 * - 설치형: 헤더를 끌면 창이 이동하고(자석 기능은 메인 프로세스가 처리), 메인 창 위에 놓으면 다시 도킹된다. 압정 = 항상 위.
 * - 웹(브라우저 팝업, webWindows.ts): 창 이동은 브라우저 제목줄로 한다. [메인 창으로 되돌리기]와 닫기만 있고 압정은 없다.
 */
export function DetachedWidget({ id }: { id: WidgetId }) {
  const ready = useData((d) => d.session.phase === 'ready');
  const pinned = useStore(uiStore, (s) => s.detached.find((d) => d.id === id)?.pinned ?? false);
  const Body = WIDGET_COMPONENTS[id];

  useEffect(() => {
    document.title = `${WIDGETS[id].title} · 투네이션 리모컨`;
    if (!desktop) return startMagnet(id); // 웹: 자석
    desktop.widgets.list().then((list) => uiStore.set({ detached: list }));
    return desktop.widgets.onChanged((list) => uiStore.set({ detached: list }));
  }, []);

  const startDrag = (e: React.PointerEvent) => {
    if (!desktop || e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    desktop.widgets.dragStart(e.screenX, e.screenY);
    let last = { x: e.screenX, y: e.screenY };
    const move = (ev: PointerEvent) => {
      last = { x: ev.screenX, y: ev.screenY };
      desktop!.widgets.dragMove(ev.screenX, ev.screenY);
    };
    // 끝나거나 끊기면(pointercancel·캡처 잃음) 꼭 dragEnd를 보낸다 — 안 보내면 메인 창이 끌기 중 상태로 남는다
    let ended = false;
    const finish = (x: number, y: number) => {
      if (ended) return;
      ended = true;
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', lost);
      el.removeEventListener('lostpointercapture', lost);
      desktop!.widgets.dragEnd(x, y);
    };
    const up = (ev: PointerEvent) => finish(ev.screenX, ev.screenY);
    const cancel = () => finish(last.x, last.y);
    // Windows에서는 창이 마우스를 따라 움직이는 동안 포인터 캡처가 풀리기도 한다.
    // 그때 끌기를 끝내 버리면 창이 자석 위치까지 따라오지 못하므로, 버튼이 아직 눌려 있으면 다시 잡고 계속한다
    const lost = (ev: PointerEvent) => {
      if (ev.buttons & 1) {
        try {
          el.setPointerCapture(e.pointerId);
          return;
        } catch {
          /* 다시 잡을 수 없으면 끝낸다 */
        }
      }
      cancel();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    // 마우스로 끄는 중이면 '취소' 신호도 캡처가 풀린 것과 똑같이 다룬다 (버튼이 눌려 있으면 계속)
    el.addEventListener('pointercancel', lost);
    el.addEventListener('lostpointercapture', lost);
  };

  return (
    <div className="h-full p-0 bg-canvas">
      <WidgetFrame
        id={id}
        showIcon
        onHeaderPointerDown={desktop ? startDrag : undefined}
        pinned={pinned}
        onTogglePin={desktop ? () => desktop!.widgets.setPinned(id, !pinned) : undefined}
        onReattach={desktop ? undefined : () => requestReattach(id)}
        onClose={() => (desktop ? desktop.widgets.close(id) : window.close())}
      >
        {ready ? <Body /> : <div className="h-full flex items-center justify-center text-caption text-text-tertiary">연결 중…</div>}
      </WidgetFrame>
      <Toasts />
    </div>
  );
}
