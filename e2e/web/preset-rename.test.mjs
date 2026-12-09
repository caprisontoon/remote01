// 레이아웃 프리셋: 저장된 프리셋의 이름을 연필 버튼으로 바꿀 수 있는지 (2.17.4)
import { ok, launchBrowser, openWeb, layoutOf, VIEWPORT, out } from '../lib.mjs';

const tiles = { donations: { x: 0, y: 0, w: 1, h: 1 } };
const browser = await launchBrowser();
const p = await browser.newPage({ viewport: VIEWPORT });
await openWeb(p, { layout: layoutOf(tiles, [{ id: 'preset-a', name: '토크 방송', tiles, createdAt: 1 }]), settings: { language: 'ko' }, waitMs: 1500 });

await p.getByRole('button', { name: '레이아웃 프리셋' }).click();
await p.getByRole('button', { name: '토크 방송 이름 바꾸기' }).click();
const input = p.locator('input[maxlength="20"]');
ok((await input.inputValue()) === '토크 방송', '이름 바꾸기 창에 지금 이름이 채워져 있음');
await input.fill('게임 방송');
await p.waitForTimeout(500); // 창이 뜨는 애니메이션이 끝난 뒤 찍는다
await p.screenshot({ path: out('preset-rename.png') });
await input.press('Enter');
await p.waitForTimeout(200);
const names = await p.locator('aside li .font-semibold').allTextContents();
ok(names.length === 1 && names[0] === '게임 방송', `이름이 바뀌고 프리셋은 그대로 1개 (${names.join(', ')})`);
const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('toona.layout')).presets.map((x) => x.name));
ok(saved[0] === '게임 방송', '바뀐 이름이 저장됨');
await browser.close();
