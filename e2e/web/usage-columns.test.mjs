// 후원 사용 위젯의 줄 수 (2.17.16): 좁아져도 이름이 잘리기 전까지는 두 줄을 지키고, 넓을 때의 줄 수는 그대로인지
import { ok, launchBrowser, openWeb, layoutOf, VIEWPORT, out } from '../lib.mjs';

const browser = await launchBrowser();
const p = await browser.newPage({ viewport: VIEWPORT });
await openWeb(p, { layout: layoutOf({ donations: { x: 0, y: 0, w: 0.6, h: 1 }, usage: { x: 0.6, y: 0, w: 0.4, h: 1 } }), settings: { language: 'ko', dockPinned: false, theme: 'light' } });
const grid = p.getByRole('region', { name: '후원 사용' }).locator('.grid');

/** 카드 묶음의 폭을 바꿔 줄 수와 잘린 이름 수를 잰다. 위젯 전체 폭은 여기에 좌우 여백 약 26px을 더한 값 */
const measure = (width) =>
  grid.evaluate((el, w) => {
    el.style.width = `${w}px`;
    const cut = [...el.querySelectorAll('.truncate')].filter((name) => name.scrollWidth > name.clientWidth).length;
    return { columns: getComputedStyle(el).gridTemplateColumns.split(' ').length, cut };
  }, width);

/** [카드 묶음 폭, 줄 수]. 고치기 전에는 200px보다 좁으면 바로 한 줄이었다 */
for (const [width, columns] of [[420, 4], [304, 3], [303, 2], [200, 2], [199, 2], [181.3, 2], [152, 2], [151, 1], [120, 1]]) {
  const now = await measure(width);
  ok(now.columns === columns && now.cut === 0, `폭 ${width}px: ${columns}줄, 잘린 이름 없음 (${now.columns}줄, 잘림 ${now.cut})`);
  if (width === 152) await p.screenshot({ path: out('two-columns.png') });
}
await browser.close();
