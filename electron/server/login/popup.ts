// 작은 로그인 창 (캡차 창·추가 인증 창) — password 방법이 ctx.openPopup으로 쓴다.
// 투네이션 로그인 페이지는 결과를 콘솔 메시지로 알린다 (기존 앱이 받던 방식, docs/server/3차-API.md):
//   console.log('[CAPTCHA_POPUP] CAPTCHA_DONE {"statusCode":200,"result":{"token":"…"}}')
// 그래서 창의 console-message를 듣다가 표시(marker)로 시작하는 메시지가 오면 뒤의 JSON을 결과로 넘긴다.
// 창은 로그인 쿠키 저장 공간(SERVER_PARTITION)을 같이 써서, 여기서 생긴 쿠키가 서버 요청에도 실린다.
import { BrowserWindow } from 'electron';
import type { LoginPopup, PopupMessage, PopupOptions } from './types';

export function openLoginPopup(o: PopupOptions & { parent: BrowserWindow | null; partition: string }): LoginPopup {
  const win = new BrowserWindow({
    width: 480,
    height: 680,
    parent: o.parent ?? undefined,
    title: o.title,
    autoHideMenuBar: true,
    webPreferences: { partition: o.partition, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // 받은 결과를 순서대로 쌓아 두고, next()가 하나씩 꺼내 간다
  const queue: PopupMessage[] = [];
  let waiter: ((m: PopupMessage) => void) | null = null;
  let ended: PopupMessage | null = null;
  const push = (m: PopupMessage) => {
    if (waiter) {
      const w = waiter;
      waiter = null;
      w(m);
    } else queue.push(m);
  };
  const end = (m: PopupMessage) => {
    if (ended) return;
    ended = m;
    push(m);
  };

  win.webContents.on('console-message', (details) => {
    const text = details.message;
    const i = text.indexOf(o.marker);
    if (i < 0) return;
    const rest = text.slice(i + o.marker.length).trim();
    let data: unknown = rest;
    try {
      data = JSON.parse(rest);
    } catch {
      /* JSON이 아니면 문자열 그대로 (받는 쪽이 실패로 다룬다) */
    }
    push({ kind: 'message', data });
  });
  win.webContents.on('did-fail-load', (_e, code, desc, _url, isMain) => {
    // -3(ERR_ABORTED)은 페이지가 스스로 다른 곳으로 넘어갈 때도 오므로 실패로 보지 않는다
    if (isMain && code !== -3) {
      end({ kind: 'failed', reason: desc });
      if (!win.isDestroyed()) win.close();
    }
  });
  // 로그인 창 안의 새 창(약관 링크 등)은 열지 않는다
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('closed', () => end({ kind: 'closed' }));
  void win.loadURL(o.url);

  return {
    next: () => {
      const m = queue.shift() ?? ended;
      return m ? Promise.resolve(m) : new Promise((r) => (waiter = r));
    },
    post: async (data) => {
      if (win.isDestroyed()) return;
      if (win.webContents.isLoading()) {
        // 다 뜨기를 기다린다. 불러오기에 실패하거나 창이 닫혀도 멈춰 있지 않게 10초까지만
        await new Promise<void>((r) => {
          const t = setTimeout(r, 10_000);
          const done = () => {
            clearTimeout(t);
            r();
          };
          win.webContents.once('did-finish-load', done);
          win.webContents.once('did-fail-load', done);
          win.once('closed', done);
        });
      }
      if (win.isDestroyed()) return;
      await win.webContents.executeJavaScript(`window.postMessage(${JSON.stringify(data)}, '*')`, true).catch(() => undefined);
    },
    close: () => {
      if (!win.isDestroyed()) win.close();
    },
  };
}
