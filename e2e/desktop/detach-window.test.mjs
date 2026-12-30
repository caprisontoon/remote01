// 위젯 독립창: 끌어도 크기가 변하지 않고, 메인 창 가장자리 14px 안에서 자석처럼 붙는지 (2.17.0 → 2.17.1 회귀 시험).
// 실제 마우스 대신 분리 창의 끌기 API(dragStart/dragMove/dragEnd, 화면 좌표)로 움직인다.
import { ok, note, launchApp, exportLog, out } from '../lib.mjs';

const { app, w } = await launchApp({ profile: 'profile-detach' });
const mainB = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.isVisible()).getBounds());
const winP = app.waitForEvent('window');
await w.evaluate((m) => window.toona.widgets.detach('vote', { screenX: m.x + m.width + 60, screenY: m.y + 100, width: 400, height: 300, title: '투표' }), mainB);
const dw = await winP;
await dw.waitForLoadState();
await dw.waitForTimeout(800);
// 창 찾기: 위젯 창은 주소에 #/widget/ 이 있다. 메인 창은 처음 띄운 창(w)과 같은 webContents
const boundsOf = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('#/widget/')).getBounds());
const mainBounds = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.isVisible() && !x.webContents.getURL().includes('#/widget/')).getBounds());
const b0 = await boundsOf();
note(`분리 창 ${JSON.stringify(b0)}, 메인 창 ${JSON.stringify(mainB)}`);
ok(b0.width === 400 && b0.height === 300, '분리 창이 요청한 크기로 열림');
ok((await dw.locator('section > header .icon-tile svg').count()) === 1, '제목 앞에 위젯 아이콘이 보임 (2.17.13)');
await dw.screenshot({ path: out('detached.png') });

// 끌기: 창 안 (50, 20) 지점을 잡고 여러 번 움직인다
const grab = { x: b0.x + 50, y: b0.y + 20 };
await dw.evaluate((g) => window.toona.widgets.dragStart(g.x, g.y), grab);
for (let i = 0; i < 80; i++) await dw.evaluate(([g, i]) => window.toona.widgets.dragMove(g.x + 100 + (i % 20) * 3, g.y + 60 + (i % 7) * 4), [grab, i]);
const b1 = await boundsOf();
ok(b1.width === 400 && b1.height === 300, `80번 움직여도 크기 그대로 (${b1.width}×${b1.height})`);

// 자석: 분리 창 왼쪽을 메인 창 오른쪽에서 10px 떨어뜨리면 붙고, 20px이면 붙지 않는다
const right = mainB.x + mainB.width;
const moveLeftEdgeTo = async (x) => {
  await dw.evaluate(([g, x, y]) => window.toona.widgets.dragMove(x + 50, y), [grab, x, mainB.y + 120]);
  return (await boundsOf()).x;
};
ok((await moveLeftEdgeTo(right + 10)) === right, '메인 창에서 10px 떨어지면 자석처럼 붙음');
ok((await moveLeftEdgeTo(right + 20)) === right + 20, '20px 떨어지면 붙지 않음');
await dw.evaluate((x) => window.toona.widgets.dragEnd(x, 0), right + 70);
await dw.waitForTimeout(300);
const b2 = await boundsOf();
ok(b2.width === 400 && b2.height === 300, `끌기를 마친 뒤에도 크기 그대로 (${b2.width}×${b2.height})`);

// 붙여 둔 뒤 메인 창을 옮긴다. 중간에 메인 창 크기가 몇 px 바뀌어도(배율이 다른 모니터로 넘어갈 때) 떨어지지 않아야 한다 (2.17.2)
await dw.evaluate((g) => window.toona.widgets.dragStart(g.x, g.y), { x: b2.x + 50, y: b2.y + 20 });
await moveLeftEdgeTo(right + 5);
await dw.evaluate((x) => window.toona.widgets.dragEnd(x, 0), right + 55);
await dw.waitForTimeout(300);
const steps = [
  { dx: 40, dy: 10, dw: 0, dh: 0 },
  { dx: 80, dy: 20, dw: 3, dh: 2 }, // 배율 반올림으로 크기가 조금 바뀜
  { dx: 120, dy: 30, dw: -4, dh: 1 },
  { dx: 160, dy: 40, dw: -4, dh: 1 },
];
let stuck = true;
for (const s of steps) {
  await app.evaluate(({ BrowserWindow }, [m, s]) => BrowserWindow.getAllWindows().find((x) => x.isVisible() && !x.webContents.getURL().includes('#/widget/')).setBounds({ x: m.x + s.dx, y: m.y + s.dy, width: m.width + s.dw, height: m.height + s.dh }), [mainB, s]);
  await dw.waitForTimeout(150);
  const [m, b] = await Promise.all([mainBounds(), boundsOf()]);
  if (Math.abs(b.x - (m.x + m.width)) > 1) {
    stuck = false;
    note(`떨어짐: 메인 ${JSON.stringify(m)}, 위젯 ${JSON.stringify(b)}`);
  }
}
// 배율이 다른 모니터로 넘어갈 때처럼, 옮긴 직후 위젯 창 크기가 바뀌면 원래 크기로 되돌아와야 한다 (2.17.3)
await app.evaluate(({ BrowserWindow }, [m]) => {
  const main = BrowserWindow.getAllWindows().find((x) => x.isVisible() && !x.webContents.getURL().includes('#/widget/'));
  const b = main.getBounds();
  main.setBounds({ ...b, x: b.x + 30 });
  setTimeout(() => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('#/widget/')).setSize(600, 450), 50);
}, [mainB]);
await dw.waitForTimeout(400);
const bDpi = await boundsOf();
ok(bDpi.width === 400 && bDpi.height === 300, `모니터를 넘으며 크기가 바뀌어도 원래 크기로 돌아옴 (${bDpi.width}×${bDpi.height})`);
await dw.waitForTimeout(600);
const [mEnd, bEnd] = await Promise.all([mainBounds(), boundsOf()]);
ok(stuck && bEnd.x === mEnd.x + mEnd.width, `메인 창을 옮기고 크기가 조금 바뀌어도 위젯 창이 붙은 채 따라옴 (메인 오른쪽 ${mEnd.x + mEnd.width}, 위젯 ${bEnd.x})`);
ok(bEnd.width === 400 && bEnd.height === 300, `따라오는 동안 위젯 크기 그대로 (${bEnd.width}×${bEnd.height})`);

// 연동 기록 저장 파일에 창 기록(모니터·창 위치·최근 변화)이 들어가는지 (2.17.5)
const { json } = await exportLog(app, w);
const win = json.windows;
const events = (win?.entries ?? []).map((e) => e.event);
note(`창 기록 ${events.length}개: ${[...new Set(events)].join(' / ')}`);
ok(win && win.displays.length >= 1 && typeof win.displays[0].scale === 'number', '기록 파일에 모니터 정보(배율 포함)가 있음');
ok(win.now.main && win.now.widgets.vote && win.now.gluedToMain.includes('vote'), '기록 파일에 지금 창 위치와 붙어 있는 창 목록이 있음');
ok(['위젯 창 분리', '위젯 끌기 시작', '위젯 끌기 끝', '메인 창 이동 시작 (붙은 창 함께)', '메인 창 이동 끝'].every((e) => events.includes(e)), '분리·끌기·메인 창 이동이 기록됨');
ok(events.some((e) => e.startsWith('위젯 크기 되돌림')), '옮긴 직후 크기가 바뀌어 되돌린 일도 기록됨');
await app.close();
