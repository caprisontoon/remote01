// 레이아웃 프리셋: 휴지통을 눌러도 바로 지우지 않고 확인을 받는지 (2.17.9)
import { ok, launchBrowser, openWeb, layoutOf, VIEWPORT, out } from '../lib.mjs';

const tiles = { donations: { x: 0, y: 0, w: 1, h: 1 } };
const browser = await launchBrowser();
const p = await browser.newPage({ viewport: VIEWPORT });
const presets = [{ id: 'preset-a', name: '토크 방송', tiles, createdAt: 1 }, { id: 'preset-b', name: '게임 방송', tiles, createdAt: 2 }];
await openWeb(p, { layout: layoutOf(tiles, presets), settings: { language: 'ko' }, waitMs: 1500 });
const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('toona.layout')).presets.map((x) => x.name).join(', '));

await p.getByRole('button', { name: '레이아웃 프리셋' }).click();
await p.getByRole('button', { name: '토크 방송 삭제' }).click();
const dialog = p.getByRole('alertdialog');
ok((await dialog.innerText()).includes('토크 방송'), '확인 창에 지울 프리셋 이름이 보임');
ok((await saved()) === '토크 방송, 게임 방송', '확인하기 전에는 지우지 않음');
await p.waitForTimeout(500); // 창이 뜨는 애니메이션이 끝난 뒤 찍는다
await p.screenshot({ path: out('preset-delete.png') });

await dialog.getByRole('button', { name: '취소' }).click();
ok((await dialog.count()) === 0 && (await saved()) === '토크 방송, 게임 방송', '취소하면 그대로');

await p.getByRole('button', { name: '토크 방송 삭제' }).click();
await dialog.getByRole('button', { name: '삭제' }).click();
await p.waitForTimeout(300);
ok((await dialog.count()) === 0 && (await saved()) === '게임 방송', '확인하면 그 프리셋만 삭제');
await browser.close();
