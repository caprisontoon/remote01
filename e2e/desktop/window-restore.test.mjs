// 끌 때의 창 크기·위치가 다음 실행에 그대로 되살아나는지 (2.17.11)
import fs from 'node:fs';
import path from 'node:path';
import { ok, note, launchApp, out } from '../lib.mjs';

const PROFILE = 'profile-restore';
const stateFile = path.join(out(PROFILE), 'window-state.json');
const saved = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const same = (a, b) => ['x', 'y', 'width', 'height'].every((k) => a?.[k] === b[k]);
/** 창들의 위치·크기 { main, vote } */
const windows = (app) => app.evaluate(({ BrowserWindow }) => Object.fromEntries(BrowserWindow.getAllWindows().map((x) => [x.webContents.getURL().includes('#/widget/') ? 'vote' : 'main', x.getBounds()])));
const setMain = (app, b) => app.evaluate(({ BrowserWindow }, b) => BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('#/widget/')).setBounds(b), b);
/** 앱이 스스로 끝날 때까지 기다린다 */
const closed = async (app, quit) => {
  const done = app.waitForEvent('close');
  await quit().catch(() => {}); // 끝나는 중이라 대답이 오지 않을 수 있다
  await done;
};

const VOTE = { x: 700, y: 200, width: 400, height: 300 };
let { app, w } = await launchApp({ profile: PROFILE });
await w.evaluate((v) => window.toona.widgets.detach('vote', { screenX: v.x, screenY: v.y, width: v.width, height: v.height, title: '투표' }), VOTE);
await w.waitForTimeout(1000);

// 크기를 바꾸자마자 창 닫기 버튼 (예전에는 0.3초를 기다리다 저장하지 못했다)
const first = { x: 60, y: 50, width: 1000, height: 760 };
await setMain(app, first);
await closed(app, () => w.evaluate(() => window.toona.window.close()));
ok(same(saved().main, first), '바꾸고 바로 닫아도 마지막 크기·위치가 저장됨');

({ app, w } = await launchApp({ profile: PROFILE }));
let now = await windows(app);
note(JSON.stringify(now));
ok(same(now.main, first), '다시 켜면 메인 창이 그 크기·위치로 열림');
ok(same(now.vote, VOTE), '분리해 둔 위젯 창도 그대로 열림');

// 업데이트 설치처럼 앱 전체를 끄는 경우
const second = { x: 120, y: 90, width: 900, height: 700 };
await setMain(app, second);
await closed(app, () => app.evaluate(({ app }) => app.quit()));
ok(same(saved().main, second) && same(saved().detached.vote?.bounds, VOTE), '앱 전체를 꺼도(업데이트 때) 메인·위젯 창이 저장됨');

// 예전 버전이 최소 크기(400×600)보다 작게 잘못 저장해 둔 값
fs.writeFileSync(stateFile, JSON.stringify({ ...saved(), main: { x: 100, y: 100, width: 559, height: 371 } }));
({ app, w } = await launchApp({ profile: PROFILE }));
now = await windows(app);
ok(now.main.width === 1280 && now.main.height === 800, `잘못 저장된 작은 크기는 버리고 기본 크기로 열림 (${now.main.width}×${now.main.height})`);
await app.close();
