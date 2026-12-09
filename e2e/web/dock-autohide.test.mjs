// Dock 자동 숨김: 실행 직후 보임 → 3초 뒤 숨김 → 아래 가장자리에 마우스 → 나타남 → Dock 위에서는 유지
//                → 벗어나면 다시 숨김. 압정을 켜 두면 계속 보임
import { ok, launchBrowser, openWeb, setStorage, VIEWPORT } from '../lib.mjs';

const browser = await launchBrowser();
const p = await browser.newPage({ viewport: VIEWPORT });
await p.mouse.move(640, 300);
await openWeb(p, { settings: { dockPinned: false }, waitMs: 800 });

const dock = p.locator('nav[aria-label="리모컨 Dock"]');
const visible = () => dock.evaluate((n) => getComputedStyle(n).opacity === '1' && !n.className.includes('pointer-events-none'));
ok(await visible(), '실행 직후 Dock이 보임');
await p.waitForTimeout(3600);
ok(!(await visible()), '3초 뒤 자동으로 숨음');
await p.mouse.move(640, 715);
await p.waitForTimeout(500);
ok(await visible(), '아래 가장자리에 마우스를 올리면 나타남');
const box = await dock.boundingBox();
await p.mouse.move(box.x + 20, box.y + box.height / 2, { steps: 3 });
await p.waitForTimeout(3000);
ok(await visible(), 'Dock 위에 있는 동안은 유지');
await p.mouse.move(640, 300, { steps: 3 });
await p.waitForTimeout(3000);
ok(!(await visible()), 'Dock에서 벗어나면 2.5초 뒤 숨음');

// 압정 켜면 계속 보임
await setStorage(p, { settings: { dockPinned: true } });
await p.reload();
await p.waitForTimeout(4500);
ok(await visible(), '압정이 켜져 있으면 계속 보임');
await browser.close();
