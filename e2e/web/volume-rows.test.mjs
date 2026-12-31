// 볼륨 제어 위젯의 채움 막대 (2.17.20): 좁은 폭에서 막대가 사라져 조절할 수 없던 문제. 폭마다 끌어서 조절되고 글자가 잘리지 않는지
import { ok, launchBrowser, openWeb, layoutOf, VIEWPORT, out } from '../lib.mjs';

const browser = await launchBrowser();
const p = await browser.newPage({ viewport: VIEWPORT });
await openWeb(p, { layout: layoutOf({ donations: { x: 0, y: 0, w: 0.6, h: 1 }, volume: { x: 0.6, y: 0, w: 0.4, h: 1 } }), settings: { language: 'ko', dockPinned: false, theme: 'light' } });
const widget = p.locator('.volume-widget');
const tts = p.getByLabel('TTS 볼륨');

/** 위젯 안쪽 크기를 바꾸고 칸 수와 잘린 글자를 잰다 */
const resize = (width, height) =>
  widget.evaluate((el, size) => {
    Object.assign(el.style, { width: `${size.width}px`, height: `${size.height}px` });
    const rows = el.querySelector('.volume-rows');
    return {
      columns: getComputedStyle(rows).gridTemplateColumns.split(' ').length,
      cut: [...el.querySelectorAll('.truncate')].filter((name) => name.scrollWidth > name.clientWidth).length,
      rowHeight: el.querySelector('.volume-row').getBoundingClientRect().height,
    };
  }, { width, height });

/** 막대의 from% 자리를 누른 채 to% 자리까지 끈다 */
const drag = async (from, to) => {
  const box = await tts.boundingBox();
  const y = box.y + box.height / 2;
  await p.mouse.move(box.x + box.width * from, y);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width * to, y, { steps: 4 });
  await p.mouse.up();
  return Number(await tts.inputValue());
};

for (const [width, height, columns] of [[288, 230, 1], [161, 230, 1], [128, 230, 1], [148, 115, 1], [400, 125, 2]]) {
  const now = await resize(width, height);
  const low = await drag(0.7, 0.2);
  const high = await drag(0.3, 0.9);
  ok(now.columns === columns && now.cut === 0 && now.rowHeight >= 24 && now.rowHeight <= 36, `${width}×${height}: ${columns}칸, 잘린 이름 없음, 줄 높이 ${now.rowHeight.toFixed(0)}px`);
  ok(Math.abs(low - 20) <= 1 && Math.abs(high - 90) <= 1, `${width}×${height}: 끈 자리만큼 바뀜 (${low}, ${high})`);
  await widget.screenshot({ path: out(`${width}x${height}.png`) });
}
await tts.focus();
await p.keyboard.press('ArrowRight');
ok((await tts.inputValue()) === '91', '키보드 오른쪽 화살표로 1씩 커짐');
await browser.close();
