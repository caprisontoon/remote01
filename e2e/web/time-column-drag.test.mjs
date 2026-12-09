// 뽑기 탭 표의 마지막 칸(일시) 경계선을 끌 때 선이 마우스를 정확히 따라오는지 (좌우 왕복, 다크 테마)
import { ok, note, launchBrowser, openWeb, layoutOf, VIEWPORT, out } from '../lib.mjs';

const browser = await launchBrowser();
const p = await browser.newPage({ viewport: VIEWPORT });
await openWeb(p, { layout: layoutOf({ donations: { x: 0, y: 0, w: 1, h: 1 } }), settings: { columnWidths: {}, theme: 'dark' }, waitMs: 1500 });
await p.getByText('뽑기', { exact: true }).first().click();
await p.waitForTimeout(600);

const ths = p.locator('thead th');
const n = await ths.count();
const lastHandle = () => ths.nth(n - 1).locator('[role=separator]');
const widths = () => ths.evaluateAll((els) => els.map((t) => Math.round(t.getBoundingClientRect().width)));
const lineX = async () => { const b = await lastHandle().boundingBox(); return Math.round(b.x + b.width / 2); };

const w0 = await widths();
const h = await lastHandle().boundingBox();
ok(!!h, '일시 칸 앞 선을 잡을 수 있음');
const x0 = h.x + h.width / 2;
await p.mouse.move(x0, h.y + 5);
await p.mouse.down();
let worst = 0;
for (const dx of [-20, -40, -60, -80, -40, 0, 30]) {
  await p.mouse.move(x0 + dx, h.y + 5, { steps: 3 });
  const mouse = Math.round(x0 + dx), line = await lineX();
  note(`끌기 ${dx}px: 마우스 ${mouse}, 선 ${line}, 칸 폭 ${JSON.stringify(await widths())}`);
  worst = Math.max(worst, Math.abs(line - mouse));
}
await p.mouse.up();
await p.waitForTimeout(300);
ok(worst <= 2, `끄는 동안 선이 마우스를 따라감 (최대 차이 ${worst}px)`);
const w1 = await widths();
ok(w1.slice(0, n - 2).every((v, i) => v === w0[i]), '앞쪽 칸들(내용 칸 앞)은 그대로');
await p.screenshot({ path: out('time-column.png'), clip: { x: 0, y: 50, width: 720, height: 200 } });
await browser.close();
