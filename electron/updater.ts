// 자동 업데이트: GitHub 릴리스(caprisontoon/remote01)의 latest.yml을 보고 새 버전이 있으면 화면에 알린다.
// 사용자가 [업데이트]를 누르면 받아서 조용히 설치하고 다시 실행한다. 설치 파일·latest.yml은 .github/workflows/release.yml이 올린다.
// 설치된 앱(app.isPackaged)에서만 확인한다. 개발 실행(npm run dev:desktop)에서는 확인하지 않는다.
// 설정 > 업데이트: 지금 확인, 자동으로 확인(켤 때) 켜기/끄기. main.ts가 앱 준비 뒤 setupUpdater()를 한 번 부르고, IPC(update:*)는 여기서 등록한다.
import { BrowserWindow, app, ipcMain } from 'electron';
import { autoUpdater } from 'electron-updater';
import fs from 'node:fs';
import path from 'node:path';

export type UpdateStatus =
  | { state: 'idle' }
  /** [지금 확인] 중 */
  | { state: 'checking' }
  /** 확인했고 최신 버전 */
  | { state: 'latest'; checkedAt: number }
  /** 확인하지 못함 (인터넷 등). 알림창은 띄우지 않고 설정에만 보인다 */
  | { state: 'checkFailed'; message: string }
  | { state: 'available'; version: string }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'downloaded'; version: string }
  | { state: 'error'; message: string };

let status: UpdateStatus = { state: 'idle' };
/** 확인된 새 버전 (오류 뒤 다시 받기에 쓴다) */
let latest = '';
/** [지금 확인]으로 시작한 확인인지 (자동 확인의 실패는 조용히 넘긴다) */
let manual = false;

const prefsFile = () => path.join(app.getPath('userData'), 'update-settings.json');
function readPrefs(): { autoCheck: boolean } {
  try {
    return { autoCheck: true, ...JSON.parse(fs.readFileSync(prefsFile(), 'utf-8')) };
  } catch {
    return { autoCheck: true };
  }
}

function send(next: UpdateStatus) {
  status = next;
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('update:status', status);
}

const friendly = (e: unknown) => {
  const m = String((e as Error)?.message ?? e);
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::|network|getaddrinfo/i.test(m)) return '인터넷에 연결할 수 없어요.';
  return m.slice(0, 200);
};

export function setupUpdater() {
  // 받을지는 사용자가 정한다 (알림창·설정에서 [업데이트])
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;

  autoUpdater.on('update-available', (info) => {
    latest = info.version;
    manual = false;
    send({ state: 'available', version: latest });
  });
  autoUpdater.on('update-not-available', () => {
    manual = false;
    send({ state: 'latest', checkedAt: Date.now() });
  });
  autoUpdater.on('download-progress', (p) => {
    send({ state: 'downloading', version: latest, percent: Math.round(p.percent) });
  });
  autoUpdater.on('update-downloaded', (info) => {
    send({ state: 'downloaded', version: info.version });
    // 다 받으면 바로 설치하고 다시 켠다 (조용히 설치, 설치 후 실행)
    setTimeout(() => {
      try {
        autoUpdater.quitAndInstall(true, true);
      } catch (e) {
        // 설치를 시작하지 못하면 '다 받음'에 멈춰 있지 않게 오류로 바꿔, [업데이트]로 다시 시도할 수 있게 한다
        send({ state: 'error', message: `업데이트를 설치하지 못했어요: ${friendly(e)}` });
      }
    }, 800);
  });
  autoUpdater.on('error', (e) => {
    // 받는 중 오류는 알림창에, [지금 확인]의 오류는 설정에만, 자동 확인의 오류(오프라인 등)는 조용히 넘긴다
    if (status.state === 'downloading' || status.state === 'available') send({ state: 'error', message: friendly(e) });
    // 설치(quitAndInstall) 실패는 '다 받음' 상태에서 온다. 그대로 두면 화면이 멈춰 있으므로 오류로 바꿔 다시 받기·설치를 할 수 있게 한다
    else if (status.state === 'downloaded') send({ state: 'error', message: `업데이트를 설치하지 못했어요: ${friendly(e)}` });
    else if (manual || status.state === 'checking') send({ state: 'checkFailed', message: friendly(e) });
    manual = false;
  });

  const check = async () => {
    if (!app.isPackaged) return send({ state: 'checkFailed', message: '개발용 실행에서는 업데이트를 확인하지 않아요. 설치한 리모컨에서 확인해 주세요.' });
    if (status.state === 'downloading' || status.state === 'downloaded') return;
    manual = true;
    send({ state: 'checking' });
    try {
      const r = await autoUpdater.checkForUpdates();
      // 같은 버전이면 update-not-available이 오지만, 결과가 없을 때를 대비한다
      if (!r && status.state === 'checking') send({ state: 'latest', checkedAt: Date.now() });
    } catch (e) {
      if (status.state === 'checking') send({ state: 'checkFailed', message: friendly(e) });
    }
  };

  ipcMain.handle('update:status', () => status);
  ipcMain.handle('update:info', () => ({ version: app.getVersion(), autoCheck: readPrefs().autoCheck, packaged: app.isPackaged }));
  ipcMain.handle('update:check', () => check());
  ipcMain.handle('update:setAutoCheck', (_e, on: boolean) => {
    try {
      fs.writeFileSync(prefsFile(), JSON.stringify({ ...readPrefs(), autoCheck: !!on }));
    } catch {
      /* 저장 실패는 무시 (다음에 다시) */
    }
  });
  ipcMain.handle('update:download', async () => {
    if (!latest || (status.state !== 'available' && status.state !== 'error')) return;
    send({ state: 'downloading', version: latest, percent: 0 });
    try {
      await autoUpdater.downloadUpdate();
    } catch (e) {
      send({ state: 'error', message: friendly(e) });
    }
  });
  ipcMain.handle('update:dismiss', () => {
    if (status.state === 'available' || status.state === 'error') send({ state: 'idle' });
  });

  if (app.isPackaged && readPrefs().autoCheck) {
    // 첫 화면이 뜬 뒤에 확인한다
    setTimeout(() => void autoUpdater.checkForUpdates().catch(() => undefined), 3000);
  }
}
