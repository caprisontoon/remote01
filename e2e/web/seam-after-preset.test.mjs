// 레이아웃 프리셋을 적용한 직후, 위젯 사이 경계(세로 이음선)를 끌면 첫 번째 끌기부터 마우스를 따라 움직이는지
// (프리셋 안 위젯 순서가 달라도 같아야 해서 두 가지 순서로 확인한다)
import { ok, note, launchBrowser, openWeb, layoutOf, VIEWPORT, out } from '../lib.mjs';

const presetOrders = {
  '사용량·크루·후원 순': { usage: { x: 0, y: 0, w: 0.25, h: 1 }, crew: { x: 0.25, y: 0, w: 0.25, h: 1 }, donations: { x: 0.5, y: 0, w: 0.5, h: 1 } },
  '후원·크루·사용량 순': { donations: { x: 0.5, y: 0, w: 0.5, h: 1 }, crew: { x: 0.25, y: 0, w: 0.25, h: 1 }, usage: { x: 0, y: 0, w: 0.25, h: 1 } },
};
// 끌기는 몇 px 움직인 뒤부터 시작되므로(끌기 문턱) 조금 덜 움직일 수 있다
const TOLERANCE = 6;

const browser = await launchBrowser();
for (const [label, tiles] of Object.entries(presetOrders)) {
  const p = await browser.newPage({ viewport: VIEWPORT });
  await openWeb(p, {
    layout: layoutOf({ usage: { x: 0, y: 0, w: 0.3, h: 1 }, donations: { x: 0.3, y: 0, w: 0.7, h: 1 } }, [{ id: 'p1', name: '세로3', createdAt: 1, tiles }]),
    waitMs: 2500,
  });
  await p.getByRole('button', { name: '레이아웃 프리셋' }).click();
  await p.waitForTimeout(400);
  await p.getByRole('button', { name: /세로3/ }).first().click();
  await p.waitForTimeout(800);

  const frames = () => p.locator('[data-frame]').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  const seamX = async () => { const b = await p.locator('.cursor-ew-resize').first().boundingBox(); return b.x + b.width / 2; };
  const total0 = (await frames()).reduce((a, b) => a + b, 0);
  for (let i = 1; i <= 3; i++) {
    const dx = 40 * i;
    const before = await seamX();
    const h = await p.locator('.cursor-ew-resize').first().boundingBox();
    await p.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await p.mouse.down();
    await p.mouse.move(h.x + h.width / 2 + dx, h.y + h.height / 2, { steps: 6 });
    await p.mouse.up();
    await p.waitForTimeout(400);
    const moved = Math.round((await seamX()) - before);
    const f = await frames();
    note(`${label} ${i}번째 끌기 +${dx}px → 경계 ${moved}px 이동, 위젯 폭 ${JSON.stringify(f)}`);
    ok(Math.abs(moved - dx) <= TOLERANCE, `${label}: ${i}번째 끌기(+${dx}px)에 경계가 마우스를 따라감 (${moved}px)`);
    ok(Math.abs(f.reduce((a, b) => a + b, 0) - total0) <= 3, `${label}: ${i}번째 끌기 뒤에도 위젯 폭 합계 그대로`);
  }
  await p.screenshot({ path: out(`seam-${label.replace(/[^\w가-힣]/g, '')}.png`) });
  await p.close();
}
await browser.close();
