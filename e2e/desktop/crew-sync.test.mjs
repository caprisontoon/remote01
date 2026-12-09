// 크루 후원: 크리에이터 페이지(서버)에서 방송을 시작·종료하면 리모컨이 따라오는지,
// 리모컨에서 종료하면 결과 화면이 뜨고 유지되는지
import { ok, FAKE, launchApp, loginToFake, layoutOf, bodyText, out } from '../lib.mjs';

await fetch(`${FAKE}/__crewlive?on=0`);
const { app, w } = await launchApp({
  layout: layoutOf({ crew: { x: 0, y: 0, w: 0.6, h: 1 }, usage: { x: 0.6, y: 0, w: 0.4, h: 1 } }),
});
await loginToFake(app, w, { settleMs: 6000 });

const crew = w.locator('section[aria-label="크루 후원"]');
const secsSince = (t) => ((Date.now() - t) / 1000).toFixed(1);
ok(!(await crew.innerText()).includes('LIVE'), '처음: 방송 없음');

// 서버에서 방송 시작 → 주기 확인으로 LIVE
await fetch(`${FAKE}/__crewlive?on=1`);
let t = Date.now();
ok(await crew.getByText('LIVE', { exact: true }).waitFor({ timeout: 15000 }).then(() => true, () => false), `크리에이터 페이지에서 방송 시작 → 리모컨 LIVE (${secsSince(t)}초)`);
await w.screenshot({ path: out('crew-live.png') });

// 서버에서 방송 종료 → 준비 화면
await fetch(`${FAKE}/__crewlive?on=0`);
t = Date.now();
ok(await crew.getByRole('button', { name: '방송 시작' }).waitFor({ timeout: 15000 }).then(() => true, () => false), `크리에이터 페이지에서 방송 종료 → 리모컨 준비 화면 (${secsSince(t)}초)`);

// 창으로 돌아오면(포커스) 주기를 기다리지 않고 바로 반영
await fetch(`${FAKE}/__crewlive?on=1`);
await app.evaluate(({ BrowserWindow }) => { const m = BrowserWindow.getAllWindows()[0]; m.blur(); m.webContents.executeJavaScript("window.dispatchEvent(new Event('focus'))"); });
t = Date.now();
ok(await crew.getByText('LIVE', { exact: true }).waitFor({ timeout: 4000 }).then(() => true, () => false), `창으로 돌아오면 바로 반영 (${secsSince(t)}초)`);

// 이 리모컨에서 종료 → 결과 화면 ("다른 곳에서 종료" 안내가 새로 생기지 않음)
const endedElsewhere = (txt) => txt.split('다른 곳에서 종료').length - 1;
const before = endedElsewhere(await bodyText(w));
await crew.getByRole('button', { name: '방송 종료' }).click();
await w.waitForTimeout(300);
await w.getByRole('button', { name: '확인' }).last().click();
await w.waitForTimeout(1500);
const txt = await bodyText(w);
ok(txt.includes('방송 결과를 확인해 보세요'), '리모컨에서 종료 → 결과 화면');
ok(endedElsewhere(txt) === before, '리모컨에서 직접 종료하면 "다른 곳에서 종료" 안내가 생기지 않음');

// 주기 확인(10초)이 지나도 결과 화면 유지
await w.waitForTimeout(11000);
ok((await crew.innerText()).includes('방송 결과를 확인해 보세요'), '결과 화면은 주기 확인 뒤에도 유지');
await app.close();
