// Dock 아이콘의 켜짐/꺼짐 표시: 켜진 위젯은 바탕을 채우고 꺼진 위젯은 비운다. 닫으면 바로 꺼짐 모양으로 바뀌는지 (2.17.12)
import { ok, launchBrowser, openWeb, layoutOf, VIEWPORT, out } from '../lib.mjs';

const browser = await launchBrowser();
const p = await browser.newPage({ viewport: VIEWPORT });
await openWeb(p, { layout: layoutOf({ donations: { x: 0, y: 0, w: 1, h: 0.6 }, volume: { x: 0, y: 0.6, w: 1, h: 0.4 } }), settings: { language: 'ko', dockPinned: true } });
const dock = p.getByRole('navigation', { name: '리모컨 Dock' });
const look = async (name) => {
  const button = dock.getByRole('button', { name, exact: true });
  await p.mouse.move(5, 5);
  await p.waitForTimeout(400); // 색이 바뀌는 시간을 기다린다
  return { pressed: await button.getAttribute('aria-pressed'), filled: await button.evaluate((el) => getComputedStyle(el).backgroundImage !== 'none') };
};
const same = (a, pressed, filled) => a.pressed === pressed && a.filled === filled;

ok(same(await look('볼륨 제어'), 'true', true), '켜진 위젯 아이콘은 바탕이 채워짐');
ok(same(await look('채팅'), 'false', false), '꺼진 위젯 아이콘은 바탕이 비어 있음');
await dock.getByRole('button', { name: '볼륨 제어', exact: true }).click();
ok(same(await look('볼륨 제어'), 'false', false), '위젯을 닫으면 꺼짐 모양으로 바뀜');
await p.screenshot({ path: out('dock.png') });
await browser.close();
