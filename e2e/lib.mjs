// E2E 테스트 공통 도우미
//
// 테스트 파일은 e2e/run.mjs가 하나씩 실행한다. 실행기가 넘겨주는 환경 변수:
//   E2E_OUT          이 테스트 전용 출력 폴더 (스크린샷·프로필·내보낸 파일). 테스트마다 새로 만든다
//   E2E_FAKE_URL     가짜 투네이션 서버 주소 (설치형 테스트)
//   E2E_PREVIEW_URL  vite preview 주소 (웹 테스트)
// 실행기 없이 파일을 바로 실행하면 아래 기본값을 쓴다 (가짜 서버·preview는 직접 띄워 둬야 한다).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron, chromium } from 'playwright-core';

// HASH · JWT: 가짜 서버가 로그인 후 주는 hash · 토큰 (기록에 새지 않았는지 확인할 때)
// withFakeServer(fn): 가짜 서버를 새로 띄워 fn(url)을 실행하고 끈다 (실행기 없이 스크립트에서 쓸 때)
export { HASH, JWT, withFakeServer } from './fake-server.mjs';

// ------------------------------------------------------------------ 경로 · 주소

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OUT = path.resolve(process.env.E2E_OUT ?? path.join(REPO, 'e2e/.out/manual'));
export const FAKE = process.env.E2E_FAKE_URL ?? 'http://127.0.0.1:4555';
export const PREVIEW = process.env.E2E_PREVIEW_URL ?? 'http://127.0.0.1:4173';
fs.mkdirSync(OUT, { recursive: true });

/** 출력 폴더 안의 파일 경로 (스크린샷 등) */
export const out = (name) => path.join(OUT, name);

// ------------------------------------------------------------------ 결과 보고

let passed = 0;
let failed = 0;

/**
 * 확인 하나를 보고한다. 실패해도 테스트는 계속 진행하고, 끝날 때 실패가 하나라도 있으면 종료 코드 1로 끝난다.
 * 실행기(run.mjs)는 이 출력의 "OK"/"FAIL" 줄을 세어 요약한다.
 */
export function ok(cond, msg) {
  if (cond) passed++;
  else failed++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  return !!cond;
}

/** 확인이 아닌 참고 정보 (요약에 세지 않는다) */
export const note = (msg) => console.log(`     ${msg}`);

// 테스트가 도중에 예외로 멈추면 그것도 FAIL 한 줄로 남긴다 (요약에 이유가 보이게). 띄운 Electron·브라우저는 Playwright가 정리한다
for (const ev of ['uncaughtException', 'unhandledRejection']) {
  process.on(ev, (e) => {
    failed++;
    console.log(`FAIL 테스트가 도중에 멈춤: ${String(e?.message ?? e).split('\n')[0]}`);
    console.error(e);
    process.exit(1);
  });
}

process.on('exit', (code) => {
  if (passed + failed === 0 && code === 0) {
    console.log('FAIL 확인(ok)을 하나도 하지 않았습니다');
    process.exitCode = 1;
  } else if (failed > 0) process.exitCode = 1;
});

// ------------------------------------------------------------------ 가짜 투네이션 서버

/** 가짜 서버의 조종 주소를 부른다. 예: await fake('/__push?k=donation') → JSON */
export async function fake(pathAndQuery) {
  const r = await fetch(FAKE + pathAndQuery);
  return r.json();
}

/** 가짜 서버가 받은 요청 기록 [{ method, path, body, auth, cookie }] */
export const fakeLog = () => fake('/__log');

// ------------------------------------------------------------------ 설치형 (Electron)

/**
 * 빌드된 설치형 앱(dist + dist-electron)을 띄운다.
 * - profile: 사용자 데이터 폴더. 같은 이름으로 다시 띄우면 저장된 설정·로그인이 남아 있다 (기본: 출력 폴더의 profile)
 * - layout / settings: localStorage의 toona.layout / toona.settings에 넣고 새로 고친다 (settings는 기존 값에 합친다)
 * @returns {Promise<{ app: import('playwright-core').ElectronApplication, w: import('playwright-core').Page, errors: string[] }>}
 */
export async function launchApp({ profile = 'profile', layout, settings } = {}) {
  const env = { ...process.env };
  delete env.VITE_DEV_SERVER_URL; // 개발 서버가 아니라 빌드된 dist/index.html을 연다
  const app = await _electron.launch({
    executablePath: path.join(REPO, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : process.platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : 'electron'),
    args: [REPO, '--no-sandbox', `--user-data-dir=${out(profile)}`],
    cwd: REPO,
    env,
  });
  const w = await app.firstWindow();
  const errors = [];
  w.on('pageerror', (e) => errors.push(e.message));
  await w.waitForLoadState();
  await w.waitForTimeout(1200);
  if (layout || settings) {
    await setStorage(w, { layout, settings });
    await w.reload();
    await w.waitForTimeout(1500);
  }
  return { app, w, errors };
}

/**
 * 가짜 서버로 로그인한다: 서버 주소를 가짜 서버로 바꾸고, 데이터 원본을 '서버'로 바꾼 뒤
 * [투네이션 로그인] → 가짜 로그인 창의 #go 를 누른다. 로그인 창이 닫히고 첫 데이터를 받을 때까지 기다린다.
 * @returns {Promise<{ loginUrl: string, loginWindowClosed: boolean }>} 로그인 창이 처음 연 주소, 로그인 뒤 창이 닫혔는지
 */
export async function loginToFake(app, w, { settleMs = 4000 } = {}) {
  await w.evaluate((f) => window.toona.server.configure(f, f.replace('http', 'ws'), f), FAKE);
  await w.evaluate(() => localStorage.setItem('toona.dataSource', 'server'));
  await w.reload();
  await w.waitForTimeout(1500);
  const winP = app.waitForEvent('window');
  await w.getByRole('button', { name: '투네이션 로그인' }).click();
  const lw = await winP;
  await lw.waitForLoadState();
  const loginUrl = lw.url();
  await lw.click('#go');
  await lw.waitForEvent('close', { timeout: 15000 }).catch(() => {});
  await w.waitForTimeout(settleMs);
  return { loginUrl, loginWindowClosed: lw.isClosed() };
}

/**
 * 설치형 앱의 [연동 기록 저장]을 실행해 저장된 JSON을 돌려준다. 저장 창은 띄우지 않고 file로 바로 저장한다.
 */
export async function exportLog(app, w, file = out('export.json')) {
  await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, file);
  const result = await w.evaluate(() => window.toona.server.exportLog());
  const text = fs.readFileSync(file, 'utf8');
  return { result, text, json: JSON.parse(text) };
}

/** shell.openExternal(링크 새 창)을 가로채 연 주소를 모은다. 이후 openedUrls(app)로 읽는다 */
export async function captureOpenExternal(app) {
  await app.evaluate(({ shell }) => { globalThis.__opened = []; shell.openExternal = async (u) => { globalThis.__opened.push(u); }; });
}
export const openedUrls = (app) => app.evaluate(() => globalThis.__opened ?? []);

// ------------------------------------------------------------------ 웹 (vite preview + 크로미움)

export const VIEWPORT = { width: 1280, height: 720 };

/**
 * 헤드리스 크로미움을 띄운다. 브라우저 위치:
 *   1) 환경 변수 PLAYWRIGHT_CHROMIUM (크롬·크로미움 실행 파일 경로)
 *   2) Playwright가 받아 둔 브라우저 (PLAYWRIGHT_BROWSERS_PATH 또는 ~/.cache/ms-playwright)
 * 둘 다 없으면 `npx playwright-core install chromium`으로 받으라고 안내한다.
 */
export async function launchBrowser() {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM || undefined;
  if (!executablePath && !fs.existsSync(chromium.executablePath())) {
    throw new Error(`크로미움을 찾지 못했습니다: ${chromium.executablePath()}\n  npx playwright-core install chromium 으로 받거나, PLAYWRIGHT_CHROMIUM에 크롬 실행 파일 경로를 넣으세요.`);
  }
  return chromium.launch({ executablePath });
}

/**
 * 웹 리모컨(vite preview)을 목업 자동 로그인 상태로 연다 (?autologin=1&ad=0: 로그인 화면·광고 팝업 없이 바로 리모컨).
 * layout / settings를 주면 localStorage에 넣고 새로 고친다 (settings는 기존 값에 합친다).
 */
export async function openWeb(page, { layout, settings, waitMs = 2000 } = {}) {
  await page.goto(`${PREVIEW}/?autologin=1&ad=0`);
  if (layout || settings) await setStorage(page, { layout, settings });
  await page.reload();
  await page.waitForTimeout(waitMs);
}

// ------------------------------------------------------------------ 공통

/** 위젯 배치. tiles: { donations: { x, y, w, h } } (0~1 비율) */
export const layoutOf = (tiles, presets = []) => ({ tiles, presets, activePresetId: null });

/** localStorage의 레이아웃·설정을 바꾼다 (새로 고쳐야 반영된다) */
export async function setStorage(page, { layout, settings } = {}) {
  await page.evaluate(({ layout, settings }) => {
    if (layout) localStorage.setItem('toona.layout', JSON.stringify(layout));
    if (settings) {
      const s = JSON.parse(localStorage.getItem('toona.settings') || '{}');
      localStorage.setItem('toona.settings', JSON.stringify({ ...s, ...settings }));
    }
  }, { layout, settings });
}

/** 화면 전체 글자 */
export const bodyText = (page) => page.evaluate(() => document.body.innerText);
