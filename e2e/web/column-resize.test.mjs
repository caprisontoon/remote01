// 후원 리스트 표의 칸 넓이 조절: 끈 칸만 넓어지고 다른 칸은 그대로, 내용 칸 최소 폭, 다시 열어도 유지
import { ok, note, launchBrowser, openWeb, layoutOf, VIEWPORT, out } from '../lib.mjs';

const browser = await launchBrowser();
const p = await browser.newPage({ viewport: VIEWPORT });
await openWeb(p, {
  layout: layoutOf({ donations: { x: 0, y: 0, w: 0.55, h: 1 } }),
  settings: { theme: 'light', columnWidths: {} },
});

// 칸 순서: 0 후원 · 1 닉네임 · 2 후원 캐시 · 3 내용 · 4 일시
const widths = () => p.locator('thead th').evaluateAll((ths) => ths.map((t) => Math.round(t.getBoundingClientRect().width)));
const handle = (i) => p.locator('thead th').nth(i).locator('[role=separator]').boundingBox();
const w0 = await widths();
note(`처음 ${JSON.stringify(w0)}`);
await p.screenshot({ path: out('columns-before.png'), clip: { x: 0, y: 50, width: 720, height: 160 } });

// 닉네임 칸 오른쪽 경계를 +120px
const h = await handle(1);
await p.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
await p.mouse.down();
await p.mouse.move(h.x + 60, h.y + 5, { steps: 5 });
await p.mouse.move(h.x + 120 + h.width / 2, h.y + 5, { steps: 5 });
await p.mouse.up();
await p.waitForTimeout(300);
const w1 = await widths();
note(`닉네임 +120 ${JSON.stringify(w1)}`);
ok(Math.abs(w1[1] - w0[1] - 120) <= 3, '닉네임 칸이 끈 만큼 넓어짐');
ok(w1[0] === w0[0] && w1[2] === w0[2] && w1[4] === w0[4], '다른 칸(후원·후원 캐시·일시)은 그대로');
ok(w1[3] >= 160, '내용 칸은 최소 160px 유지');

// 후원 캐시 칸 줄이기
const h2 = await handle(2);
await p.mouse.move(h2.x + h2.width / 2, h2.y + 5);
await p.mouse.down();
await p.mouse.move(h2.x - 30, h2.y + 5, { steps: 5 });
await p.mouse.up();
await p.waitForTimeout(300);
const w2 = await widths();
ok(w2[0] === w1[0] && w2[1] === w1[1], '후원 캐시를 줄여도 앞 칸은 그대로');

// 일시 칸: 앞 선을 왼쪽으로 60px → 일시가 넓어지고 앞 칸은 그대로
const h4 = await handle(4);
ok(!!h4, '일시 칸 앞 선을 잡을 수 있음');
if (h4) {
  await p.mouse.move(h4.x + h4.width / 2, h4.y + 5);
  await p.mouse.down();
  await p.mouse.move(h4.x - 60 + h4.width / 2, h4.y + 5, { steps: 6 });
  await p.mouse.up();
  await p.waitForTimeout(300);
  const wt = await widths();
  ok(Math.abs(wt[4] - w2[4] - 60) <= 3 && wt[0] === w2[0] && wt[1] === w2[1] && wt[2] === w2[2], '일시 칸이 60px 넓어지고 앞 칸은 그대로');
}

await p.reload();
await p.waitForTimeout(1500);
const w3 = await widths();
ok(Math.abs(w3[1] - w1[1]) <= 2, '다시 열어도 폭 유지');
await p.locator('thead th').nth(1).hover();
await p.screenshot({ path: out('columns-after.png'), clip: { x: 0, y: 50, width: 720, height: 160 } });
await browser.close();
