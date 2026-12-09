// 위젯 추가 중(Dock에서 꺼내 끌고 있는 중) Esc → 추가가 취소되고 Dock이 다시 보이는지 (끌기 상태가 풀림)
import { ok, launchBrowser, openWeb, layoutOf, VIEWPORT } from '../lib.mjs';

const browser = await launchBrowser();
const p = await browser.newPage({ viewport: VIEWPORT });
await openWeb(p, { layout: layoutOf({ donations: { x: 0, y: 0, w: 1, h: 1 } }), settings: { dockPinned: true, language: 'ko' }, waitMs: 1500 });

// Dock의 4번째 위젯 버튼 → 추가 중인 위젯(z-40 프레임)이 생긴다
await p.locator('nav[aria-label="리모컨 Dock"] button').nth(3).click();
await p.waitForTimeout(500);
const placing = p.locator('[data-frame].z-40').first();
ok((await placing.count()) > 0, '위젯 추가 시작');
const hb = await placing.boundingBox();
await p.mouse.move(hb.x + 40, hb.y + 15);
await p.mouse.down();
await p.mouse.move(hb.x + 200, hb.y + 100, { steps: 6 });
await p.keyboard.press('Escape');
await p.waitForTimeout(300);
await p.mouse.up();
await p.waitForTimeout(400);

const st = await p.evaluate(() => ({
  placing: !!document.querySelector('[data-frame].z-40'),
  dockHidden: document.querySelector('nav[aria-label="리모컨 Dock"]').className.includes('pointer-events-none'),
}));
ok(!st.placing, '추가 중인 위젯이 취소됨');
ok(!st.dockHidden, 'Dock이 다시 보임 (끌기 상태가 풀림)');
await browser.close();
