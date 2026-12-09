// 위젯 독립창: 끌어도 크기가 변하지 않고, 메인 창 가장자리 14px 안에서 자석처럼 붙는지 (2.17.0 → 2.17.1 회귀 시험).
// 실제 마우스 대신 분리 창의 끌기 API(dragStart/dragMove/dragEnd, 화면 좌표)로 움직인다.
import { ok, note, launchApp } from '../lib.mjs';

const { app, w } = await launchApp({ profile: 'profile-detach' });
const mainB = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
const winP = app.waitForEvent('window');
await w.evaluate((m) => window.toona.widgets.detach('vote', { screenX: m.x + m.width + 60, screenY: m.y + 100, width: 400, height: 300, title: '투표' }), mainB);
const dw = await winP;
await dw.waitForLoadState();
await dw.waitForTimeout(800);
const boundsOf = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((x) => x.getBounds()).find((b) => b.width === 400 || b.height === 300) ?? BrowserWindow.getAllWindows()[1].getBounds());
const b0 = await boundsOf();
note(`분리 창 ${JSON.stringify(b0)}, 메인 창 ${JSON.stringify(mainB)}`);
ok(b0.width === 400 && b0.height === 300, '분리 창이 요청한 크기로 열림');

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
await app.close();
