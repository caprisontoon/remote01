// 후원 필터 창과 뽑기 검색 옵션 창 (2.17.22): 검색어 입력칸이 창 밖으로 밀려나던 문제, 필터가 길어 스크롤해야 하던 문제
import { ok, launchBrowser, openWeb, layoutOf, out } from '../lib.mjs';

const browser = await launchBrowser();
for (const [width, height, narrow] of [[620, 560, false], [390, 700, true]]) {
  const p = await browser.newPage({ viewport: { width, height } });
  await openWeb(p, { layout: layoutOf({ donations: { x: 0, y: 0, w: 1, h: 1 } }), settings: { language: 'ko', theme: 'light', dockPinned: false } });

  await p.getByRole('button', { name: '필터' }).click();
  const groups = p.locator('.filter-groups');
  const filter = await groups.evaluate((el) => ({ left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right, scroll: el.scrollHeight - el.clientHeight, wide: el.scrollWidth - el.clientWidth }));
  ok(filter.left >= 8 && filter.right <= width - 8 && filter.wide <= 0, `${width}px: 필터 창이 화면 안에 있음`);
  if (!narrow) ok(filter.scroll <= 0, `${width}px: 필터를 스크롤 없이 다 볼 수 있음`);
  await p.waitForTimeout(300); // 창이 떠오르는 애니메이션이 끝난 모습을 찍는다
  await p.screenshot({ path: out(`filter-${width}.png`) });
  await p.getByRole('button', { name: '닫기' }).last().click();

  await p.getByText('뽑기', { exact: true }).first().click();
  await p.getByRole('button', { name: '뽑기 검색' }).click();
  await p.getByRole('button', { name: '검색 옵션' }).first().click();
  const dialog = p.getByRole('dialog');
  const frame = await dialog.boundingBox();
  const inside = await dialog.locator('input, select').evaluateAll((els, box) => els.every((el) => { const r = el.getBoundingClientRect(); return r.width >= 60 && r.left >= box.x + 8 && r.right <= box.x + box.width - 8; }), frame);
  ok(inside, `${width}px: 검색 옵션의 모든 칸이 창 안에 있음`);
  await p.waitForTimeout(300); // 창이 떠오르는 애니메이션이 끝난 모습을 찍는다
  await p.screenshot({ path: out(`options-${width}.png`) });

  const from = dialog.getByLabel('시작일');
  const monthAgo = await from.inputValue();
  await dialog.getByRole('button', { name: '오늘' }).click();
  ok((await from.inputValue()) === (await dialog.getByLabel('종료일').inputValue()) && (await from.inputValue()) !== monthAgo, `${width}px: [오늘]을 누르면 시작일과 종료일이 오늘`);
  await dialog.getByLabel('검색어 입력').fill('없는검색어');
  await dialog.getByRole('button', { name: '초기화' }).click();
  ok((await from.inputValue()) === monthAgo && (await dialog.getByLabel('검색어 입력').inputValue()) === '', `${width}px: [초기화]로 처음 값으로 돌아감`);
  await dialog.getByLabel('검색어 입력').fill('없는검색어');
  await dialog.getByRole('button', { name: '검색', exact: true }).click();
  await p.getByText('일치하는 결과가 없습니다.').waitFor();
  ok((await dialog.count()) === 0, `${width}px: 검색하면 창이 닫히고 결과가 나옴`);
  await p.close();
}
await browser.close();
