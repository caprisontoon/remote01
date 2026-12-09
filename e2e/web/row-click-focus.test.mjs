// 후원 행: 마우스로 누른 뒤에는 행 버튼이 남지 않고(시간이 다시 보임), 키보드(Tab)로 행에 가면 버튼이 보이는지.
// (2.16.3에서 키보드 접근을 넣으며 마우스 클릭에도 버튼이 남던 문제의 회귀 시험)
import { ok, launchBrowser, openWeb, layoutOf, VIEWPORT } from '../lib.mjs';

const browser = await launchBrowser();
const p = await browser.newPage({ viewport: VIEWPORT });
await openWeb(p, { layout: layoutOf({ donations: { x: 0, y: 0, w: 1, h: 1 } }), settings: { language: 'ko' }, waitMs: 1500 });

const row = p.locator('tr[data-id]').nth(2);
await row.hover();
await p.waitForTimeout(200);
await row.getByRole('button', { name: '재생' }).click();
await p.waitForTimeout(200);
await p.mouse.move(5, 700);
await p.waitForTimeout(300);
ok(!(await row.getByRole('button', { name: '재생' }).isVisible()), '마우스로 누른 뒤 마우스를 떼면 행 버튼이 사라짐');

let shown = -1;
for (let i = 0; i < 40 && shown < 0; i++) {
  await p.keyboard.press('Tab');
  shown = await p.evaluate(() => {
    const a = document.activeElement;
    return a && a.tagName === 'TR' ? [...a.querySelectorAll('button')].filter((x) => x.offsetParent).length : -1;
  });
}
ok(shown > 0, `키보드로 행에 가면 행 버튼이 보임 (${shown}개)`);
await browser.close();
