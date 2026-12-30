// 설치형 리모컨(Electron) 메인 프로세스의 시작점. package.json의 main(dist-electron/main.cjs)으로 빌드된다.
// 웹 리모컨과 같은 화면(dist)을 띄우고, 설치형 전용 기능을 맡는다:
//  - 창: 메인 창, 위젯 독립창 분리/복귀, 자석 기능, 압정(항상 위), 벽지 관리창, 창 위치 저장
//  - 전역 단축키, 창 사이 상태 전달(sync)
//  - 투네이션 연동: 서버 로그인·요청·실시간(server/), 알림창 URL 실시간 후원(toonation.ts),
//    방송 채팅(chat.ts), 재생 중인 후원 표시(alertboxMirror.ts), 자동 업데이트(updater.ts)
// 화면과는 preload.ts가 내보내는 window.toona(IPC)로만 주고받는다. IPC 이름은 preload.ts와 같아야 한다.
import { BrowserWindow, app, globalShortcut, ipcMain, screen, session, shell, type IpcMainEvent, type Rectangle, type Session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { anchorTo, attachedGroup, placeAt, snap, type Anchor, type Box } from './magnet';
import { isMostlyVisible } from './screenBounds';
import { keepOpeningBounds, sameBounds } from './openingBounds';
import { logWindow, scaleAt, watchDisplays, windowLogSnapshot } from './windowLog';
import { ToonationFeed } from './toonation';
import { ToonaServer } from './server/toonaServer';
import { SERVER_PARTITION } from './server/sessionStore';
import { YOUTUBE_EMBED_REFERER } from './server/endpoints';
import { ALERTBOX_PARTITION, AlertboxMirror } from './alertboxMirror';
import { ChatHub } from './chat';
import { setupUpdater } from './updater';

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
// 최소 창 크기: 가로는 모바일 화면 정도(400px)까지 줄일 수 있다 — 좁은 창에서는 상단 바·Dock·설정이 촘촘한 모양으로 바뀐다.
// 세로는 600px (Ground Control 750보다 작은 기존 값 유지).
const MAIN_MIN = { width: 400, height: 600 };
/** 위젯 독립창 최소 크기 (Ground Control 플로팅 위젯과 같은 150×150) */
const WIDGET_MIN = { width: 150, height: 150 };

interface DetachedInfo {
  bounds: Rectangle;
  pinned: boolean;
  title: string;
}
interface SavedState {
  main?: Rectangle;
  maximized?: boolean;
  detached: Record<string, DetachedInfo>;
}

const statePath = () => path.join(app.getPath('userData'), 'window-state.json');
function readState(): SavedState {
  try {
    return { detached: {}, ...JSON.parse(fs.readFileSync(statePath(), 'utf8')) };
  } catch {
    return { detached: {} };
  }
}
let state: SavedState = { detached: {} };
let saveTimer: NodeJS.Timeout | undefined;
function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveStateNow, 300);
}
/** 바로 저장. 끌 때는 300ms를 기다리는 동안 프로그램이 먼저 끝나 마지막 크기·위치를 잃는다 (2.17.11) */
function saveStateNow() {
  clearTimeout(saveTimer);
  try {
    fs.writeFileSync(statePath(), JSON.stringify(state, null, 2));
  } catch {
    /* 저장 실패는 무시 (다음 저장 때 재시도) */
  }
}

let main: BrowserWindow | null = null;
/** 메인 창이 아직 열리는 중인지 (openingBounds.ts). 여는 중에 바뀐 크기·위치는 저장하지 않는다 */
let isMainOpening = () => false;
/** 앱을 끄는 중. 위젯 창이 메인 창보다 먼저 닫혀도 다음 실행 때 되살린다 (업데이트 설치 때도 같다) */
let quitting = false;
/** keepInState: 앱 종료로 닫힐 때만 true — 다음 실행에서 복원한다 (p26 리모컨 종료 시 상태 저장) */
/** holdSizeUntil: 이 시각까지는 프로그램이 옮기는 중이라, 크기가 바뀌면 사용자가 바꾼 게 아니라 보고 되돌린다 (moveWidget 설명) */
type DetachedEntry = { win: BrowserWindow; info: DetachedInfo; keepInState: boolean; holdSizeUntil: number; restores: number };
const detached = new Map<string, DetachedEntry>();

const preload = path.join(__dirname, 'preload.cjs');
const INDEX_FILE = path.join(__dirname, '../dist/index.html');

function load(win: BrowserWindow, hash = '') {
  if (DEV_URL) void win.loadURL(`${DEV_URL}${hash ? `#${hash}` : ''}`);
  else void win.loadFile(INDEX_FILE, hash ? { hash } : undefined);
}

/** 앱 화면(dist/index.html) 주소인지. 다른 file:// 주소(창에 끌어다 놓은 파일 등)는 false */
function isAppIndex(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'file:') return false;
    const p = path.resolve(fileURLToPath(u));
    const want = path.resolve(INDEX_FILE);
    // 윈도우는 경로의 대소문자를 구분하지 않는다
    return process.platform === 'win32' ? p.toLowerCase() === want.toLowerCase() : p === want;
  } catch {
    return false;
  }
}

/**
 * 저장해 둔 창 위치가 지금 연결된 화면에서 절반 이상 보이면 그대로 쓴다.
 * 아니면(모니터를 뺀 경우 등) 위치를 버리고 주 화면 가운데에 연다 (x·y를 주지 않으면 가운데에 열린다).
 */
function onScreen(saved: Rectangle | undefined, size: { width: number; height: number }): Partial<Rectangle> {
  if (saved && isMostlyVisible(saved, screen.getAllDisplays().map((d) => d.workArea))) return saved;
  const wa = screen.getPrimaryDisplay().workArea;
  return { width: Math.min(size.width, wa.width), height: Math.min(size.height, wa.height) };
}

/** 창의 최대화 상태를 그 창의 화면에 알린다 (더블클릭·OS 스냅으로 바뀐 경우까지 제목 표시줄 아이콘이 맞도록) */
function reportMaximized(win: BrowserWindow) {
  const send = () => {
    if (!win.isDestroyed()) win.webContents.send('window:maximized', win.isMaximized());
  };
  win.on('maximize', send);
  win.on('unmaximize', send);
  win.webContents.on('did-finish-load', send);
}

/**
 * 권한 요청(마이크·카메라·위치·알림 등)은 허용 목록 밖이면 모두 거절한다. 기본값은 묻지 않고 허용이다.
 * (통합 알림창의 소리 자동 재생은 권한이 아니라 autoplayPolicy로 켜므로 영향이 없다)
 */
function limitPermissions(ses: Session, allowed: readonly string[]) {
  ses.setPermissionRequestHandler((_wc, permission, cb) => cb(allowed.includes(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => allowed.includes(permission));
}

function guardNavigation(win: BrowserWindow) {
  // 외부 링크는 앱 안이 아니라 기본 브라우저로 연다
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    // 앱 화면으로의 이동만 허용한다. 창에 파일을 끌어다 놓으면 그 파일로 이동하려 하는데,
    // 다른 file:// 페이지가 앱 대신 뜨면(HTML이면 프리로드 API까지 쓸 수 있다) 안 되므로 막는다
    const allowed = DEV_URL ? url.startsWith(DEV_URL) : isAppIndex(url);
    if (!allowed) {
      e.preventDefault();
      if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    }
  });
}

const webPreferences = { preload, contextIsolation: true, nodeIntegration: false, sandbox: true };

/** 저장된 메인 창 위치·크기. 최소 크기보다 작으면 배율 문제로 잘못 저장된 값이라 버린다 (2.17.10까지 그렇게 저장될 수 있었다) */
function savedMainBounds(): Rectangle | undefined {
  const saved = state.main;
  return saved && saved.width >= MAIN_MIN.width && saved.height >= MAIN_MIN.height ? saved : undefined;
}

function createMain() {
  const saved = savedMainBounds();
  const place = onScreen(saved, saved ?? { width: 1280, height: 800 });
  main = new BrowserWindow({
    ...place,
    minWidth: MAIN_MIN.width,
    minHeight: MAIN_MIN.height,
    frame: false,
    show: false,
    title: '투네이션 리모컨',
    backgroundColor: '#f2f2f7',
    webPreferences,
  });
  if (saved && place === saved) {
    isMainOpening = keepOpeningBounds(main, saved, (got) => logWindow('메인 창 크기·위치 바로잡음 (여는 중, 모니터 배율 때문일 수 있음)', 'main', { want: saved, got, scale: scaleAt(got) }));
  }
  if (state.maximized) main.maximize();
  logWindow('메인 창 열림', 'main', { bounds: main.getBounds(), saved: state.main, maximized: state.maximized, scale: scaleAt(main.getBounds()) });
  guardNavigation(main);
  reportMaximized(main);
  load(main);
  main.once('ready-to-show', () => main?.show());
  main.webContents.once('did-finish-load', restoreDetached);

  // 메인 창을 옮기면 붙어 있는 위젯 창도 함께 이동 (p27).
  // 함께 옮길 창(carry)은 한 번 끌기를 시작할 때만 정하고, 각 창이 메인 창의 어느 모서리에 붙어 있었는지(anchor)를
  // 기억해 그 모서리를 따라 놓는다. 듀얼 모니터에서 배율이 다른 화면으로 넘어가면 메인 창의 크기·위치가 몇 px씩
  // 바뀌는데, 움직일 때마다 '맞닿았는지'를 다시 따지면 그 순간 자석이 떨어졌다 (2.17.2)
  let last = main.getBounds();
  let carry: { id: string; anchor: Anchor; size: { width: number; height: number } }[] | null = null;
  let carryTimer: ReturnType<typeof setTimeout> | undefined;
  const placeCarried = (m: Box) => {
    for (const c of carry ?? []) {
      const entry = detached.get(c.id);
      if (!entry) continue; // 옮기는 중에 닫힌 창
      // 크기는 고정해서 옮긴다 (Windows 배율에서 위치만 되풀이해 바꾸면 창이 조금씩 커지는 문제 방지)
      moveWidget(entry, placeAt(m, c.anchor, c.size));
    }
  };
  // 끌기가 끝나면 마지막으로 한 번 더 정확히 맞춰 둔다 (모니터를 넘으며 생긴 오차 정리)
  const endCarry = () => {
    clearTimeout(carryTimer);
    if (!main || !carry) return;
    const m = main.getBounds();
    placeCarried(m);
    logWindow('메인 창 이동 끝', 'main', {
      bounds: m,
      scale: scaleAt(m),
      widgets: carry.map((c) => ({ id: c.id, want: detached.get(c.id)?.info.bounds, got: detached.get(c.id)?.win.getBounds() })),
    });
    carry = null;
    saveState();
  };
  main.on('move', () => {
    if (!main || main.isMaximized() || main.isMinimized()) return;
    const now = main.getBounds();
    // 여는 중에 자리를 바로잡는 것은 사용자가 옮긴 게 아니므로 위젯 창을 데려가지 않는다
    if (isMainOpening()) {
      last = now;
      return;
    }
    if (!carry && (now.x !== last.x || now.y !== last.y)) {
      const boxes = new Map<string, Box>([...detached].map(([id, d]) => [id, d.win.getBounds()]));
      // 크기는 옮기기 시작할 때 값으로 고정한다 (모니터를 넘으며 바뀐 크기를 따라가지 않게)
      carry = attachedGroup(last, boxes).map((id) => ({ id, anchor: anchorTo(last, boxes.get(id)!), size: stableSize(detached.get(id)!) }));
      if (carry.length) logWindow('메인 창 이동 시작 (붙은 창 함께)', 'main', { from: last, scale: scaleAt(last), carry });
    }
    if (carry) placeCarried(now);
    // 'moved'(끌기 끝)가 오지 않는 경우를 대비해, 0.4초 동안 움직임이 없어도 끝난 것으로 본다
    clearTimeout(carryTimer);
    carryTimer = setTimeout(endCarry, 400);
    last = now;
    rememberMain();
  });
  main.on('moved', endCarry);
  main.on('resize', () => {
    // 배율이 다른 모니터로 넘어가면 Windows가 창 크기도 바꾼다. 옮기는 중이면 붙은 창도 새 모서리에 맞춘다
    if (main && carry) {
      const b = main.getBounds();
      if (b.width !== last.width || b.height !== last.height) logWindow('메인 창 크기 바뀜 (옮기는 중, 모니터 배율 때문일 수 있음)', 'main', { from: last, to: b, scale: scaleAt(b) });
      placeCarried(b);
    }
    if (main) last = main.getBounds();
    rememberMain();
  });
  main.on('close', () => {
    rememberMain();
    saveStateNow();
    // 메인을 닫으면 독립창도 닫되, 다음 실행에서 복원할 수 있게 상태는 남긴다
    for (const d of detached.values()) {
      d.keepInState = true;
      d.win.close();
    }
    wallpaperWin?.close();
  });
  main.on('closed', () => {
    main = null;
    app.quit();
  });
}

function rememberMain() {
  if (!main || isMainOpening()) return;
  state.maximized = main.isMaximized();
  if (!state.maximized && !main.isMinimized()) {
    // 반올림 오차만큼만 다르면 저장한 값을 그대로 둔다 (켤 때마다 1px씩 쌓이지 않게)
    const now = main.getBounds();
    if (!state.main || !sameBounds(now, state.main)) state.main = now;
  }
  saveState();
}

function notifyWidgets() {
  const list = [...detached].map(([id, d]) => ({ id, pinned: d.info.pinned }));
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('widgets:changed', list);
}

/**
 * 위젯 창의 크기: 저장해 둔 크기와 실제 크기가 2px 안이면 저장한 크기를 쓴다 (Windows 배율의 반올림 오차가 쌓이지 않게).
 * 그보다 크게 다르면 Windows 스냅(Win+방향키) 등으로 크기 조절 신호 없이 바뀐 것이라 실제 크기를 쓰고 저장한다.
 */
function stableSize(entry: DetachedEntry): { width: number; height: number } {
  const b = entry.win.getBounds();
  const s = entry.info.bounds;
  if (s && Math.abs(b.width - s.width) <= 2 && Math.abs(b.height - s.height) <= 2) return { width: s.width, height: s.height };
  // 프로그램이 옮긴 직후에 달라진 크기는 모니터 배율 때문이므로 받아들이지 않는다
  if (s && Date.now() < entry.holdSizeUntil) return { width: s.width, height: s.height };
  logWindow('위젯 크기 받아들임 (크기 조절 신호 없이 바뀜)', idOfEntry(entry), { saved: s, now: b, scale: scaleAt(b) });
  entry.info.bounds = { ...(s ?? b), width: b.width, height: b.height };
  return { width: b.width, height: b.height };
}

/** 프로그램이 위젯 창을 옮긴 뒤 이 시간(ms) 동안은 크기가 바뀌어도 되돌린다 */
const HOLD_SIZE_MS = 600;
const differs = (a: { width: number; height: number }, b: { width: number; height: number }) =>
  Math.abs(a.width - b.width) > 2 || Math.abs(a.height - b.height) > 2;

/**
 * 프로그램이 위젯 창을 옮긴다 (메인 창 따라가기 · 헤더 끌기). 크기는 rect 그대로 고정한다.
 * 배율이 다른 듀얼 모니터(예: 100% ↔ 150%)를 넘는 순간, Windows가 창 크기를 새 배율에 맞춰 바꾸면서
 * 위젯 창이 커지거나 작아지는 문제가 있었다 (2.17.3). 그래서
 * - 지정한 크기와 다르게 놓이면 한 번 더 지정해 바로잡고,
 * - 옮긴 직후 잠깐(HOLD_SIZE_MS) 동안 생기는 크기 변화는 사용자가 바꾼 게 아니므로 되돌린다 (createDetached의 'resize').
 */
function moveWidget(entry: DetachedEntry, rect: Box) {
  entry.holdSizeUntil = Date.now() + HOLD_SIZE_MS;
  entry.restores = 0;
  entry.info.bounds = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  entry.win.setBounds(entry.info.bounds);
  const got = entry.win.getBounds();
  if (differs(got, rect)) {
    entry.win.setBounds(entry.info.bounds);
    logWindow('위젯 크기 바로잡음 (지정한 크기와 다르게 놓임)', idOfEntry(entry), { want: rect, got, after: entry.win.getBounds(), scale: scaleAt(got) });
  }
}

/** 기록용: 위젯 창의 id */
function idOfEntry(entry: DetachedEntry): string | undefined {
  return [...detached].find(([, d]) => d === entry)?.[0];
}

/** restore: 지난 실행에서 저장한 창을 다시 여는 것 (화면 밖이면 가운데로). 새로 분리할 때는 놓은 자리 그대로 연다 */
function createDetached(id: string, info: DetachedInfo, restore = false) {
  if (detached.has(id)) {
    detached.get(id)!.win.focus();
    return;
  }
  const place = restore ? onScreen(info.bounds, info.bounds) : info.bounds;
  const win = new BrowserWindow({
    ...place,
    minWidth: WIDGET_MIN.width,
    minHeight: WIDGET_MIN.height,
    frame: false,
    title: info.title,
    backgroundColor: '#ffffff',
    webPreferences,
  });
  guardNavigation(win);
  reportMaximized(win);
  load(win, `/widget/${id}`);
  if (info.pinned) win.setAlwaysOnTop(true, 'floating');
  // 화면 밖이라 가운데로 옮겨 열었을 때만 그 위치를 저장한다.
  // (열자마자 늘 getBounds()로 덮어쓰면 Windows 배율에서 1px씩 커진 크기가 저장돼, 열 때마다 창이 커진다)
  if (place.x === undefined) info.bounds = { ...win.getBounds(), width: place.width ?? info.bounds.width, height: place.height ?? info.bounds.height };
  const entry: DetachedEntry = { win, info, keepInState: false, holdSizeUntil: 0, restores: 0 };
  logWindow(restore ? '위젯 창 다시 열림 (지난 실행)' : '위젯 창 분리', id, { want: place, got: win.getBounds(), scale: scaleAt(win.getBounds()) });
  detached.set(id, entry);
  state.detached[id] = info;
  saveState();
  // 옮겼을 때는 위치만, 크기를 바꿨을 때만 크기를 저장한다 (옮기기만 해도 크기가 조금씩 달라져 쌓이지 않게)
  win.on('moved', () => { entry.info.bounds = { ...entry.info.bounds, x: win.getBounds().x, y: win.getBounds().y }; saveState(); });
  win.on('resized', () => {
    if (Date.now() < entry.holdSizeUntil) return; // 모니터 배율 때문에 바뀐 크기는 저장하지 않는다
    logWindow('위젯 크기 바꿈 (사용자)', id, { from: entry.info.bounds, to: win.getBounds() });
    entry.info.bounds = win.getBounds();
    saveState();
  });
  // 옮긴 직후 모니터 배율 때문에 크기가 바뀌면 원래 크기로 되돌린다 (moveWidget 설명). 서로 되돌리기를 반복하지 않게 3번까지만
  win.on('resize', () => {
    if (Date.now() >= entry.holdSizeUntil || entry.restores >= 3) return;
    if (!differs(win.getBounds(), entry.info.bounds)) return;
    entry.restores++;
    logWindow('위젯 크기 되돌림 (옮긴 직후 바뀜, 모니터 배율 때문일 수 있음)', id, { saved: entry.info.bounds, now: win.getBounds(), scale: scaleAt(win.getBounds()), count: entry.restores });
    setImmediate(() => {
      if (!win.isDestroyed()) win.setBounds(entry.info.bounds);
    });
  });
  // 배율이 다른 모니터에서는 만들 때 준 크기와 다르게 열릴 수 있어 한 번 더 지정한다 (openingBounds.ts 설명, 2.17.11)
  if (restore) moveWidget(entry, info.bounds);
  win.on('closed', () => {
    logWindow('위젯 창 닫힘', id);
    detached.delete(id);
    if (!entry.keepInState && !quitting) delete state.detached[id];
    saveState();
    notifyWidgets();
  });
  notifyWidgets();
}

function showMain() {
  if (!main) return;
  if (main.isMinimized()) main.restore();
  main.show();
  main.focus();
}

function restoreDetached() {
  for (const [id, info] of Object.entries(state.detached)) createDetached(id, info, true);
}

// ---------------------------------------------------------------- IPC

const senderWindow = (e: IpcMainEvent) => BrowserWindow.fromWebContents(e.sender);
const detachedIdOf = (e: IpcMainEvent) => [...detached].find(([, d]) => d.win.webContents === e.sender)?.[0];

ipcMain.on('window:minimize', (e) => senderWindow(e)?.minimize());
ipcMain.on('window:toggleMaximize', (e) => {
  const w = senderWindow(e);
  if (w) w.isMaximized() ? w.unmaximize() : w.maximize();
});
ipcMain.on('window:close', (e) => senderWindow(e)?.close());
ipcMain.handle('window:isMaximized', (e) => BrowserWindow.fromWebContents(e.sender)?.isMaximized() ?? false);
ipcMain.on('window:setPinned', (e, on: boolean) => {
  const w = senderWindow(e);
  w?.setAlwaysOnTop(on, 'floating');
  if (on) w?.moveTop();
});

ipcMain.on('widgets:detach', (_e, id: string, o: { screenX: number; screenY: number; width: number; height: number; title: string }) => {
  createDetached(id, {
    bounds: { x: o.screenX, y: o.screenY, width: Math.max(o.width, WIDGET_MIN.width), height: Math.max(o.height, WIDGET_MIN.height) },
    pinned: false,
    title: o.title,
  });
});
ipcMain.on('widgets:close', (_e, id: string) => detached.get(id)?.win.close());

// 벽지 관리창 (기존 앱과 같이 창 하나: 1280×750, 최소 400×400, 프레임 없음). 이미 열려 있으면 앞으로
let wallpaperWin: BrowserWindow | null = null;
ipcMain.on('wallpaper:open', () => {
  if (wallpaperWin && !wallpaperWin.isDestroyed()) {
    if (wallpaperWin.isMinimized()) wallpaperWin.restore();
    wallpaperWin.focus();
    return;
  }
  const win = new BrowserWindow({ width: 1280, height: 750, minWidth: 400, minHeight: 400, frame: false, title: '벽지 관리창', backgroundColor: '#1a1e29', webPreferences });
  wallpaperWin = win;
  guardNavigation(win);
  reportMaximized(win);
  load(win, '/wallpaper');
  win.on('closed', () => {
    if (wallpaperWin === win) wallpaperWin = null;
  });
});
ipcMain.on('wallpaper:close', () => wallpaperWin?.close());
ipcMain.on('widgets:reattach', (_e, id: string) => {
  detached.get(id)?.win.close();
});
ipcMain.on('widgets:setPinned', (_e, id: string, on: boolean) => {
  const d = detached.get(id);
  if (!d) return;
  // 압정 on: 다른 창보다 항상 위. 여러 개면 최근에 켠 창이 가장 위 (p28)
  d.win.setAlwaysOnTop(on, 'floating');
  if (on) d.win.moveTop();
  d.info.pinned = on;
  saveState();
  notifyWidgets();
});
ipcMain.handle('widgets:list', () => [...detached].map(([id, d]) => ({ id, pinned: d.info.pinned })));

// 독립창 헤더 드래그: 창 이동 + 자석 + 메인 창 위로 끌어오기(드레그 인)
/** 끄는 중인 위젯 창. 크기(w·h)는 끌기 시작 때 값으로 고정한다 (아래 dragMove 설명) */
let drag: { id: string; offX: number; offY: number; w: number; h: number; overMain: boolean } | null = null;

/**
 * 끌기 중인 마우스 위치(화면 좌표). Windows에서는 메인 프로세스가 직접 읽는다.
 * 배율이 다른 듀얼 모니터에서는 위젯 창이 보내 주는 좌표(screenX/Y)와 창 위치(getBounds)의 기준이 어긋나,
 * 다른 모니터로 넘어간 창은 마우스를 제대로 따라오지 못하고 자석도 약해진 것처럼 보였다 (2.17.2).
 * 다른 OS(그리고 자동 시험)에서는 창이 보내 준 좌표를 그대로 쓴다.
 */
function cursorAt(sx: number, sy: number) {
  return process.platform === 'win32' ? screen.getCursorScreenPoint() : { x: sx, y: sy };
}

function mainContentPoint(sx: number, sy: number) {
  if (!main || main.isMinimized()) return null;
  const c = main.getContentBounds();
  if (sx < c.x || sy < c.y || sx > c.x + c.width || sy > c.y + c.height) return null;
  return { clientX: sx - c.x, clientY: sy - c.y };
}

ipcMain.on('widgets:dragStart', (e, x: number, y: number) => {
  const { x: sx, y: sy } = cursorAt(x, y);
  const id = detachedIdOf(e);
  if (!id) return;
  const d = detached.get(id)!;
  const b = d.win.getBounds();
  // 크기는 저장해 둔 값을 기준으로 고정한다 (Windows 배율에서 읽을 때마다 1px씩 커질 수 있어, 끌 때마다 쌓이지 않게)
  const size = stableSize(d);
  drag = { id, offX: sx - b.x, offY: sy - b.y, w: size.width, h: size.height, overMain: false };
  logWindow('위젯 끌기 시작', id, { bounds: b, size, cursor: { x: sx, y: sy }, fromPage: { x, y }, scale: scaleAt(b) });
});
ipcMain.on('widgets:dragMove', (e, x: number, y: number) => {
  if (!drag || detachedIdOf(e) !== drag.id) return;
  const { x: sx, y: sy } = cursorAt(x, y);
  const d = detached.get(drag.id)!;
  const others: Box[] = [main?.getBounds(), ...[...detached].filter(([k]) => k !== drag!.id).map(([, x]) => x.win.getBounds())].filter((x): x is Rectangle => !!x);
  const next = snap({ x: Math.round(sx - drag.offX), y: Math.round(sy - drag.offY), width: drag.w, height: drag.h }, others);
  // 위치만 바꾸되 크기도 함께 지정한다. Windows 배율(125% 등)에서는 setPosition·getBounds를 되풀이하면
  // 반올림 때문에 창이 1px씩 커지는 문제가 있어, 끌기 시작 때 크기로 고정한다
  moveWidget(d, { x: next.x, y: next.y, width: drag.w, height: drag.h });
  const p = mainContentPoint(sx, sy);
  if (p) {
    main!.webContents.send('widgets:dragOver', { id: drag.id, ...p });
    drag.overMain = true;
  } else if (drag.overMain) {
    main?.webContents.send('widgets:dragOver', null);
    drag.overMain = false;
  }
});
ipcMain.on('widgets:dragEnd', (e, x: number, y: number) => {
  if (!drag || detachedIdOf(e) !== drag.id) return;
  const { x: sx, y: sy } = cursorAt(x, y);
  const p = mainContentPoint(sx, sy);
  if (p) main!.webContents.send('widgets:drop', { id: drag.id, ...p });
  else if (drag.overMain) main?.webContents.send('widgets:dragOver', null);
  const d = detached.get(drag.id);
  if (d) {
    const b = d.win.getBounds();
    const glued = !!main && attachedGroup(main.getBounds(), new Map([[drag.id, b as Box]])).length > 0;
    logWindow(p ? '위젯 끌기 끝 (메인 창으로 되돌림)' : '위젯 끌기 끝', drag.id, { bounds: b, want: d.info.bounds, gluedToMain: glued, cursor: { x: sx, y: sy }, scale: scaleAt(b) });
    d.info.bounds = { ...d.info.bounds, x: b.x, y: b.y };
    saveState();
  }
  drag = null;
});

// 창 간 상태 동기화: 받은 메시지를 다른 모든 창에 전달
ipcMain.on('sync:post', (e, msg: unknown) => {
  for (const w of BrowserWindow.getAllWindows()) if (w.webContents !== e.sender) w.webContents.send('sync:msg', msg);
});

// 전역 단축키 (p15): 다른 프로그램보다 우선. 등록 실패(충돌)는 결과로 알려준다.
ipcMain.handle('shortcuts:set', (_e, list: { id: string; action: string; accelerator: string }[]) => {
  globalShortcut.unregisterAll();
  return list.map((s) => {
    if (!s.action || !s.accelerator) return { id: s.id, ok: true };
    try {
      const ok = globalShortcut.register(s.accelerator, () => main?.webContents.send('shortcut', s.action));
      return { id: s.id, ok };
    } catch {
      return { id: s.id, ok: false };
    }
  });
});

// 투네이션 실시간 후원 수신. 받은 원본 메시지 20개는 필드 확인(진단)용으로 보관한다.
const rawMessages: unknown[] = [];
const toonation = new ToonationFeed(
  (status) => main?.webContents.send('toonation:status', status),
  (donation) => main?.webContents.send('toonation:donation', donation),
  (raw) => {
    rawMessages.unshift(raw);
    rawMessages.length = Math.min(rawMessages.length, 20);
  },
);
ipcMain.handle('toonation:connect', (_e, input: string) => toonation.connect(input));
ipcMain.handle('toonation:disconnect', () => toonation.disconnect());
ipcMain.handle('toonation:rawMessages', () => rawMessages);

// 투네이션 서버(개발 서버) 연동. 설정의 '데이터 연결'이 개발 서버일 때 렌더러가 사용한다.
let server: ToonaServer | null = null;
// 로그아웃(서버 주소 변경·강제 로그아웃 포함) 때는 채팅·통합 알림창 미러도 메인 프로세스에서 함께 멈춘다
const srv = () =>
  (server ??= new ToonaServer(
    (ev) => main?.webContents.send('server:event', ev),
    () => {
      chat.stop();
      alertbox.stop();
    },
  ));
ipcMain.handle('server:info', () => srv().info());
ipcMain.handle('server:configure', (_e, host: string, wsBase: string, apiHost?: string) => srv().configure(host, wsBase, apiHost));
ipcMain.handle('server:call', (_e, c: Parameters<ToonaServer['call']>[0]) => srv().call(c, main));
ipcMain.handle('server:fetchText', (_e, url: string) => srv().fetchText(url));
// 로그인: 로그인 화면은 켜진 방법(endpoints.ts LOGIN_METHODS)만 server:login으로 부른다
ipcMain.handle('server:loginMethods', () => srv().loginMethods());
ipcMain.handle('server:login', (_e, method: string, input?: unknown) => srv().login(String(method), input, main));
// 예전 이름 (화면 호환). 설정 화면의 '웹 리모컨 주소로 연결'은 LOGIN_METHODS와 관계없이 쓸 수 있어야 해서 켜짐 확인을 하지 않는다
ipcMain.handle('server:loginWeb', () => srv().login('web', undefined, main, false));
ipcMain.handle('server:loginController', (_e, url: string) => srv().login('controller', url, main, false));
ipcMain.handle('server:refreshChannels', () => srv().refreshChannels());
ipcMain.handle('server:logout', () => srv().logout());
ipcMain.handle('server:connect', () => srv().connect());
ipcMain.handle('server:disconnect', () => srv().disconnect());
ipcMain.handle('server:fetch', (_e, what: Parameters<ToonaServer['fetch']>[0]) => srv().fetch(what));
ipcMain.handle('server:command', (_e, c: Parameters<ToonaServer['command']>[0]) => srv().command(c));
ipcMain.handle('server:exportLog', () => srv().exportLog(main, { windows: windowsSnapshot() }));

/** 연동 기록 파일에 함께 넣는 창 기록: 지금 창 위치들 + 모니터 + 최근 창 변화 (windowLog.ts) */
function windowsSnapshot() {
  const mb = main?.getBounds();
  const boxes = new Map<string, Box>([...detached].map(([id, d]) => [id, d.win.getBounds()]));
  return windowLogSnapshot({
    main: main && mb ? { bounds: mb, maximized: main.isMaximized(), scale: scaleAt(mb) } : null,
    widgets: Object.fromEntries([...detached].map(([id, d]) => [id, { bounds: boxes.get(id), saved: d.info.bounds, pinned: d.info.pinned, scale: scaleAt(d.win.getBounds()) }])),
    gluedToMain: mb ? attachedGroup(mb, boxes) : [],
  });
}
ipcMain.handle('server:toonaAdAgree', (_e, agree: boolean) => srv().toonaAdAgree(!!agree));
ipcMain.handle('server:note', (_e, text: string, body?: unknown) => srv().note(String(text).slice(0, 500), body));
// 실제 방송 채팅 (연결 계정의 트위치·치지직 채널)
const chat = new ChatHub(
  (msg) => main?.webContents.send('server:event', { type: 'chat', msg }),
  (status) => main?.webContents.send('server:event', { type: 'chatStatus', status }),
  (text) => console.warn(text),
);
ipcMain.handle('server:chatStart', (_e, channels: { twitch?: string; chzzk?: string }) => chat.start(channels));
ipcMain.handle('server:chatStop', () => chat.stop());
// 재생 중인 후원 표시: 통합 알림창을 보이지 않게 열어 지금 재생 중인 알림을 읽는다
const alertbox = new AlertboxMirror(
  (playing) => main?.webContents.send('server:event', { type: 'alertboxPlaying', playing }),
  (state) => main?.webContents.send('server:event', { type: 'alertboxState', state }),
  (text) => srv().note(text),
);
ipcMain.handle('server:alertboxStart', (_e, url: string) => alertbox.start(String(url ?? '')));
ipcMain.handle('server:alertboxStop', () => alertbox.stop());

ipcMain.on('app:openExternal', (_e, url: string) => {
  if (/^https?:\/\//.test(url)) void shell.openExternal(url);
});
ipcMain.on('app:quit', () => app.quit());

// ---------------------------------------------------------------- 앱 수명주기

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showMain());
  app.whenReady().then(() => {
    // 영상 후원 미리보기: 유튜브 embed는 Referer가 없으면(file:// 페이지) 재생을 막으므로 embed 요청에만 붙인다
    session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube.com/embed/*', 'https://www.youtube-nocookie.com/embed/*'] }, (d, cb) => {
      if (!d.requestHeaders.Referer) d.requestHeaders.Referer = YOUTUBE_EMBED_REFERER;
      cb({ requestHeaders: d.requestHeaders });
    });
    // 권한: 기본 세션은 영상 후원 미리보기(유튜브 embed)의 전체 화면만, 로그인 창·통합 알림창은 아무것도 허용하지 않는다
    limitPermissions(session.defaultSession, ['fullscreen']);
    limitPermissions(session.fromPartition(SERVER_PARTITION), []);
    limitPermissions(session.fromPartition(ALERTBOX_PARTITION), []);
    state = readState();
    watchDisplays();
    createMain();
    setupUpdater();
  });
  app.on('before-quit', () => {
    quitting = true;
    rememberMain();
    saveStateNow();
  });
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });
  app.on('window-all-closed', () => app.quit());
}
