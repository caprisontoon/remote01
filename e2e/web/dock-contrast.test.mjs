// Dock이 위젯 위로 올라와도 구분되는지 (2.17.15): 바탕색이 위젯과 다르고, 테두리가 위젯 바탕 대비 충분히 진한지 (라이트·다크)
import { ok, note, launchBrowser, openWeb, layoutOf, VIEWPORT, out } from '../lib.mjs';

/** 위젯 바탕과 Dock 테두리의 최소 명암비. 고치기 전에는 라이트 1.2, 다크 1.7이었다 */
const MIN_LINE_CONTRAST = 2;
const LAYOUT = { donations: { x: 0, y: 0, w: 0.6, h: 0.6 }, quick: { x: 0, y: 0.6, w: 0.3, h: 0.4 }, video: { x: 0.3, y: 0.6, w: 0.3, h: 0.4 }, volume: { x: 0.6, y: 0, w: 0.4, h: 1 } };

/** 'rgb(r, g, b)'의 상대 밝기 (WCAG) */
const luminance = (rgb) => {
  const [r, g, b] = rgb.match(/\d+/g).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const browser = await launchBrowser();
for (const theme of ['light', 'dark']) {
  const p = await browser.newPage({ viewport: VIEWPORT });
  await openWeb(p, { layout: layoutOf(LAYOUT), settings: { language: 'ko', dockPinned: false, theme }, waitMs: 800 });
  await p.mouse.move(640, 715); // 아래 가장자리: 숨은 Dock이 위젯 위로 올라온다
  await p.waitForTimeout(600);
  const colorsOf = (locator) => locator.evaluate((el) => ({ background: getComputedStyle(el).backgroundColor, line: getComputedStyle(el).borderTopColor }));
  const dock = await colorsOf(p.locator('.dock-bar'));
  const widget = await colorsOf(p.getByRole('region', { name: '볼륨 제어' }));
  const line = contrast(dock.line, widget.background);
  note(`${theme}: 위젯 ${widget.background} · Dock ${dock.background} · 테두리 명암비 ${line.toFixed(2)}`);
  ok(dock.background !== widget.background, `${theme}: Dock 바탕이 위젯 바탕과 다름`);
  ok(line >= MIN_LINE_CONTRAST, `${theme}: Dock 테두리가 위젯 바탕에서 또렷함`);
  await p.getByRole('button', { name: '투표', exact: true }).hover();
  await p.waitForTimeout(400);
  await p.screenshot({ path: out(`${theme}.png`) });
  await p.close();
}
await browser.close();
