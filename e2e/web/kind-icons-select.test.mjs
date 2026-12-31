// 후원 종류 아이콘, 체크박스, 선택 목록, SNS 로그인 아이콘 (2.17.19)
import { ok, launchBrowser, openWeb, layoutOf, VIEWPORT, out } from '../lib.mjs';

const browser = await launchBrowser();
const p = await browser.newPage({ viewport: VIEWPORT });
await p.goto('http://localhost:4173/?ad=0');
await p.getByRole('button', { name: '카카오' }).waitFor();
const snsIcons = await Promise.all(['유튜브', '치지직', '트위치', '카카오'].map((name) => p.getByRole('button', { name, exact: true }).locator('svg').count()));
ok(snsIcons.every((n) => n === 1), 'SNS 로그인 버튼 네 개에 아이콘이 있음');
await p.screenshot({ path: out('login.png') });

await openWeb(p, { layout: layoutOf({ donations: { x: 0, y: 0, w: 0.6, h: 1 }, drawRemain: { x: 0.6, y: 0, w: 0.4, h: 1 } }), settings: { language: 'ko', theme: 'light', dockPinned: false } });
const rows = p.locator('tbody tr[data-id]');
ok((await rows.locator('.kind-icon svg').count()) === (await p.locator('tr[data-id] td:first-child').filter({ has: p.locator('.kind-icon') }).count()) && (await rows.locator('.kind-icon svg').count()) > 5, '후원 리스트의 종류마다 아이콘이 있음');

// 필터 체크박스: 끄면 그 종류가 목록에서 사라진다
const textRows = () => rows.locator('td:first-child').getByText('텍스트', { exact: true }).count();
const before = await textRows();
await p.getByRole('button', { name: '필터' }).click();
await p.getByRole('checkbox', { name: '텍스트', exact: true }).click();
ok(before > 0 && (await textRows()) === 0, '필터에서 텍스트를 끄면 목록에서 사라짐');
await p.screenshot({ path: out('filter.png') });
await p.getByRole('checkbox', { name: '텍스트', exact: true }).click();

// 필터 묶음: 제목 앞 체크박스로 그 묶음만 한 번에 켜고 끈다
const box = (name) => p.getByRole('checkbox', { name, exact: true });
const twitchKinds = ['트위치 구독', '트위치 팔로우', '트위치 비트', '트위치 구독선물', '트위치 구독선물 개수', '트위치 레이드'];
const twitchOn = async () => (await Promise.all(twitchKinds.map((name) => box(name).isChecked()))).filter(Boolean).length;
ok((await p.getByRole('group').count()) === 4, '필터가 네 묶음으로 나뉨');
await box('트위치').click();
ok((await twitchOn()) === 0 && (await box('유튜브 구독').isChecked()) && (await box('텍스트').isChecked()), '트위치 묶음만 한 번에 꺼짐');
await box('트위치 비트').click();
ok(await box('트위치').evaluate((el) => el.indeterminate), '일부만 켜면 묶음 제목은 가운데 줄 표시');
await box('트위치').click();
ok((await twitchOn()) === 6 && (await box('전체 선택').isChecked()), '다시 누르면 묶음 전체가 켜짐');
await p.getByRole('button', { name: '닫기' }).last().click();

// 선택 목록: 마우스와 키보드로 고르기
const select = p.locator('#draw-board');
const first = await select.inputValue();
await select.click();
await p.waitForTimeout(300);
await p.screenshot({ path: out('select.png') });
await select.locator('option').nth(1).click();
const second = await select.inputValue();
ok(second !== first, '펼친 목록을 눌러 고를 수 있음');
await select.focus();
await p.keyboard.press('Enter');
await p.keyboard.press('ArrowUp');
await p.keyboard.press('Enter');
ok((await select.inputValue()) === first, '키보드로 고를 수 있음');
await browser.close();
