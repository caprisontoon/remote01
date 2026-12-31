// 뽑기 탭에서 상품·일시 사이 선을 끌 때: 왼쪽 칸(상품)이 조절되고 선이 마우스를 정확히 따라오는지.
// 표가 위젯보다 넓어 오른쪽 끝까지 가로 스크롤한 상태에서도 확인한다 (2.16.2, 2.17.17)
import { ok, note, launchBrowser, openWeb, layoutOf, VIEWPORT, out } from '../lib.mjs';

const browser = await launchBrowser();
for (const { name, w } of [{ name: '넓은 위젯', w: 1 }, { name: '가로 스크롤한 좁은 위젯', w: 0.45 }]) {
  const p = await browser.newPage({ viewport: VIEWPORT });
  const rest = w < 1 ? { usage: { x: w, y: 0, w: 1 - w, h: 1 } } : {};
  await openWeb(p, { layout: layoutOf({ donations: { x: 0, y: 0, w, h: 1 }, ...rest }), settings: { language: 'ko', columnWidths: {}, theme: 'dark' }, waitMs: 1500 });
  await p.getByRole('tab', { name: '뽑기' }).click();
  await p.waitForTimeout(600);
  const scrolled = await p.locator('thead').evaluate((el) => { const box = el.closest('table').parentElement; box.scrollLeft = 9999; return box.scrollLeft; });
  note(`${name}: 가로 스크롤 ${scrolled}px`);
  if (w < 1) ok(scrolled > 0, `${name}: 표가 위젯보다 넓음`);

  const ths = p.locator('thead th');
  const last = (await ths.count()) - 1;
  const handle = ths.nth(last - 1).locator('[role=separator]');
  const widths = () => ths.evaluateAll((els) => els.map((t) => Math.round(t.getBoundingClientRect().width)));
  const w0 = await widths();
  const h = await handle.boundingBox();
  const x0 = h.x + h.width / 2;
  await p.mouse.move(x0, h.y + 5);
  await p.mouse.down();
  let worst = 0;
  for (const dx of [-20, -40, -60, -80, -40, 0, 30]) {
    await p.mouse.move(x0 + dx, h.y + 5, { steps: 3 });
    const b = await handle.boundingBox();
    const now = await widths();
    note(`끌기 ${dx}px: 선 ${Math.round(b.x + b.width / 2 - x0)}, 칸 폭 ${JSON.stringify(now)}`);
    worst = Math.max(worst, Math.abs(b.x + b.width / 2 - x0 - dx), Math.abs(now[last - 1] - w0[last - 1] - dx));
  }
  ok(worst <= 2, `${name}: 선이 마우스를 따라가고 상품 칸이 그만큼 바뀜 (최대 차이 ${worst.toFixed(1)}px)`);
  await p.mouse.up();
  await p.waitForTimeout(300);
  const w1 = await widths();
  ok(Math.abs(w1[last - 1] - w0[last - 1] - 30) <= 2 && w1.slice(0, last - 1).every((v, i) => v === w0[i]), `${name}: 손을 떼도 상품 칸 폭이 유지되고 앞 칸들은 그대로`);
  await p.screenshot({ path: out(`${w}.png`), clip: { x: 0, y: 50, width: 720, height: 200 } });
  await p.close();
}
await browser.close();
