// 렌더러에 노출하는 설치형 전용 API (window.toona). src/platform.ts의 DesktopBridge와 같은 모양이다.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

const on = <T,>(channel: string, cb: (payload: T) => void) => {
  const h = (_e: IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, h);
  return () => {
    ipcRenderer.removeListener(channel, h);
  };
};

contextBridge.exposeInMainWorld('toona', {
  platform: process.platform,
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    toggleMaximize: () => ipcRenderer.send('window:toggleMaximize'),
    close: () => ipcRenderer.send('window:close'),
    setPinned: (on: boolean) => ipcRenderer.send('window:setPinned', on),
    /** 이 창이 지금 최대화되어 있는지 */
    isMaximized: (): Promise<boolean> => ipcRenderer.invoke('window:isMaximized'),
    /** 최대화 상태가 바뀔 때(불러온 직후 한 번 포함) 알림. 돌려준 함수로 구독을 끝낸다 */
    onMaximized: (cb: (maximized: boolean) => void) => on('window:maximized', cb),
  },
  wallpaper: {
    open: () => ipcRenderer.send('wallpaper:open'),
    close: () => ipcRenderer.send('wallpaper:close'),
  },
  widgets: {
    detach: (id: string, opts: unknown) => ipcRenderer.send('widgets:detach', id, opts),
    close: (id: string) => ipcRenderer.send('widgets:close', id),
    reattach: (id: string) => ipcRenderer.send('widgets:reattach', id),
    setPinned: (id: string, pinned: boolean) => ipcRenderer.send('widgets:setPinned', id, pinned),
    list: () => ipcRenderer.invoke('widgets:list'),
    onChanged: (cb: (list: unknown) => void) => on('widgets:changed', cb),
    dragStart: (x: number, y: number) => ipcRenderer.send('widgets:dragStart', x, y),
    dragMove: (x: number, y: number) => ipcRenderer.send('widgets:dragMove', x, y),
    dragEnd: (x: number, y: number) => ipcRenderer.send('widgets:dragEnd', x, y),
    onDragOver: (cb: (p: unknown) => void) => on('widgets:dragOver', cb),
    onDrop: (cb: (p: unknown) => void) => on('widgets:drop', cb),
  },
  sync: {
    post: (msg: unknown) => ipcRenderer.send('sync:post', msg),
    on: (cb: (msg: unknown) => void) => on('sync:msg', cb),
  },
  setShortcuts: (list: unknown) => ipcRenderer.invoke('shortcuts:set', list),
  onShortcut: (cb: (action: string) => void) => on('shortcut', cb),
  toonation: {
    connect: (input: string) => ipcRenderer.invoke('toonation:connect', input),
    disconnect: () => ipcRenderer.invoke('toonation:disconnect'),
    rawMessages: () => ipcRenderer.invoke('toonation:rawMessages'),
    onStatus: (cb: (s: unknown) => void) => on('toonation:status', cb),
    onDonation: (cb: (d: unknown) => void) => on('toonation:donation', cb),
  },
  server: {
    info: () => ipcRenderer.invoke('server:info'),
    configure: (host: string, wsBase: string, apiHost?: string) => ipcRenderer.invoke('server:configure', host, wsBase, apiHost),
    call: (c: unknown) => ipcRenderer.invoke('server:call', c),
    fetchText: (url: string) => ipcRenderer.invoke('server:fetchText', url),
    loginWeb: () => ipcRenderer.invoke('server:loginWeb'),
    refreshChannels: () => ipcRenderer.invoke('server:refreshChannels'),
    loginController: (url: string) => ipcRenderer.invoke('server:loginController', url),
    logout: () => ipcRenderer.invoke('server:logout'),
    connect: () => ipcRenderer.invoke('server:connect'),
    disconnect: () => ipcRenderer.invoke('server:disconnect'),
    fetch: (what: string) => ipcRenderer.invoke('server:fetch', what),
    command: (c: unknown) => ipcRenderer.invoke('server:command', c),
    exportLog: () => ipcRenderer.invoke('server:exportLog'),
    toonaAdAgree: (agree: boolean) => ipcRenderer.invoke('server:toonaAdAgree', agree),
    note: (text: string, body?: unknown) => ipcRenderer.invoke('server:note', text, body),
    chatStart: (channels: unknown) => ipcRenderer.invoke('server:chatStart', channels),
    chatStop: () => ipcRenderer.invoke('server:chatStop'),
    alertboxStart: (url: string) => ipcRenderer.invoke('server:alertboxStart', url),
    alertboxStop: () => ipcRenderer.invoke('server:alertboxStop'),
    onEvent: (cb: (ev: unknown) => void) => on('server:event', cb),
  },
  updates: {
    status: () => ipcRenderer.invoke('update:status'),
    info: () => ipcRenderer.invoke('update:info'),
    check: () => ipcRenderer.invoke('update:check'),
    setAutoCheck: (on: boolean) => ipcRenderer.invoke('update:setAutoCheck', on),
    download: () => ipcRenderer.invoke('update:download'),
    dismiss: () => ipcRenderer.invoke('update:dismiss'),
    onStatus: (cb: (s: unknown) => void) => on('update:status', cb),
  },
  openExternal: (url: string) => ipcRenderer.send('app:openExternal', url),
  quit: () => ipcRenderer.send('app:quit'),
});
