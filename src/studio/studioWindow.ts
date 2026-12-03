// 방송 스튜디오 창 열기 · 리모컨 창과 주고받기 (추가 전달서 §1)
// - 설치형: 메인 프로세스가 스튜디오 창(BrowserWindow)을 하나만 띄우고, 송출 상태를 리모컨 창에 알린다.
// - 웹: window.open(이름 'toona-studio')으로 새 창. 같은 이름이면 기존 창을 다시 쓴다. 창 사이는 BroadcastChannel.
// - 새 창을 못 열면(팝업 차단) 예전처럼 리모컨 화면 위에 스튜디오를 띄운다.
import { desktop, type StudioLive } from '../platform';
import { createStore } from '../state/store';
import { uiStore } from '../state/ui';
import { focusWidget } from '../shell/focusWidget';
import type { WidgetId } from '../types';

/** 리모컨 창에서 보는 스튜디오 송출 상태 ([● LIVE 01:12:34 스튜디오] 버튼) */
export const studioLiveStore = createStore<StudioLive>({ state: 'off' });

type Msg = { type: 'live'; live: StudioLive } | { type: 'showRemote'; widget?: string } | { type: 'hello' };
const bc = !desktop && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('toona-studio') : null;
let webStudio: Window | null = null;

/** 리모컨 창: [방송 스튜디오] */
export function openStudio() {
  if (desktop?.studio) return desktop.studio.open();
  if (webStudio && !webStudio.closed) return webStudio.focus();
  const w = window.open(`${location.pathname}${location.search}#/studio`, 'toona-studio', 'popup=yes,width=1440,height=860');
  if (w) {
    webStudio = w;
    w.focus();
  } else uiStore.set({ studioOpen: true });
}

/** 스튜디오 창: [리모컨 창 보기] / [리모컨에서 보기] */
export function showRemote(widget?: WidgetId) {
  if (uiStore.get().studioOpen) {
    // 같은 창 위에 띄운 경우(팝업 차단 대비)
    uiStore.set({ studioOpen: false });
    if (widget) focusWidget(widget);
    return;
  }
  if (desktop?.studio) return desktop.studio.showRemote(widget);
  bc?.postMessage({ type: 'showRemote', widget } satisfies Msg);
  try {
    window.opener?.focus();
  } catch {
    /* 다른 창 포커스는 브라우저가 막을 수 있다 */
  }
}

/** 스튜디오 창: 송출 상태를 리모컨 창에 알린다 */
export function publishLive(live: StudioLive) {
  studioLiveStore.set(live);
  if (desktop?.studio) desktop.studio.setLive(live);
  else bc?.postMessage({ type: 'live', live } satisfies Msg);
}

/** 리모컨 창: 스튜디오 송출 상태 받기 + [리모컨에서 보기] 요청 처리 */
export function listenStudio() {
  if (desktop?.studio) {
    void desktop.studio.getLive().then((l) => studioLiveStore.set(l));
    const off1 = desktop.studio.onLive((l) => studioLiveStore.set(l));
    const off2 = desktop.studio.onFocusWidget((id) => focusWidget(id as WidgetId));
    return () => {
      off1();
      off2();
    };
  }
  if (!bc) return () => {};
  const h = (e: MessageEvent<Msg>) => {
    if (e.data?.type === 'live') studioLiveStore.set(e.data.live);
    if (e.data?.type === 'showRemote') {
      window.focus();
      if (e.data.widget) focusWidget(e.data.widget as WidgetId);
    }
  };
  bc.addEventListener('message', h);
  bc.postMessage({ type: 'hello' } satisfies Msg);
  return () => bc.removeEventListener('message', h);
}

/** 웹 스튜디오 창: 새로 연 리모컨 창이 상태를 물으면 다시 알린다 */
export function answerHello(get: () => StudioLive) {
  if (!bc) return () => {};
  const h = (e: MessageEvent<Msg>) => e.data?.type === 'hello' && bc.postMessage({ type: 'live', live: get() } satisfies Msg);
  bc.addEventListener('message', h);
  return () => bc.removeEventListener('message', h);
}
