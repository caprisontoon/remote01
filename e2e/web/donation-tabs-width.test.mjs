// 후원 리스트의 통합 알림·게임·뽑기 탭이 같은 폭에서 표↔카드로 바뀌는지 (2.17.9: 뽑기만 640px, 나머지는 520px였음)
import { ok, note, launchBrowser, openWeb, layoutOf, VIEWPORT, out } from '../lib.mjs';

const TABS = ['통합 알림', '게임', '뽑기'];
/** 위젯이 창의 55%라 위젯 폭은 약 430~790px — 카드(520px)와 가로 스크롤(650px) 기준을 모두 지난다 */
const WINDOW_WIDTHS = [800, 900, 960, 1000, 1060, 1120, 1180, 1200, 1300, 1420];

const browser = await launchBrowser();
const p = await browser.newPage({ viewport: VIEWPORT });
await openWeb(p, { layout: layoutOf({ donations: { x: 0, y: 0, w: 0.55, h: 1 }, usage: { x: 0.55, y: 0, w: 0.45, h: 1 } }), settings: { language: 'ko', columnWidths: {} } });

/** 탭의 지금 모양: 표인지 카드인지, 가로 스크롤이 있는지 */
const look = async (tab) => {
  await p.getByRole('tab', { name: tab }).click();
  await p.waitForTimeout(150);
  return p.evaluate(() => {
    const table = document.querySelector('thead')?.closest('table');
    const box = document.querySelector('[role=tablist]').closest('.h-full').getBoundingClientRect();
    return { width: Math.round(box.width), kind: table ? '표' : '카드', scroll: !!table && table.parentElement.scrollWidth > table.parentElement.clientWidth + 1, rows: document.querySelectorAll('[data-id]').length };
  });
};

const kinds = new Set();
for (const width of WINDOW_WIDTHS) {
  await p.setViewportSize({ width, height: VIEWPORT.height });
  await p.waitForTimeout(200);
  const [all, game, draw] = [await look(TABS[0]), await look(TABS[1]), await look(TABS[2])];
  note(`위젯 ${all.width}px: ${[all, game, draw].map((x, i) => `${TABS[i]} ${x.kind}${x.scroll ? '(가로 스크롤)' : ''}`).join(' · ')}`);
  kinds.add(all.kind);
  ok(all.rows > 0 && game.rows > 0 && draw.rows > 0, '세 탭 모두 목록이 있음');
  ok(all.kind === game.kind && all.kind === draw.kind, `위젯 ${all.width}px: 세 탭 모양이 같음`);
  ok(all.scroll === draw.scroll, `위젯 ${all.width}px: 통합 알림과 뽑기의 가로 스크롤 여부가 같음`);
  if (width === 1060 || width === 900) for (const [i, tab] of TABS.entries()) { await look(tab); await p.screenshot({ path: out(`${width}-${i}.png`) }); }
}
ok(kinds.size === 2, '확인한 폭 안에 표와 카드가 모두 있음');
await browser.close();
