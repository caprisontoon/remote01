// 로그인 전 화면(로그아웃 상태)에서도 창을 끌어 옮기고 최소화·최대화·닫기를 할 수 있는지 (2.17.7)
// 진입 화면에는 상단 바가 없어 창을 잡을 곳이 없었다. 실제 마우스 끌기는 Windows 창 기능이라
// 여기서는 끌기 영역(-webkit-app-region: drag)이 맨 위에 있고 창 버튼이 동작하는지 확인한다.
import { ok, launchApp, out } from '../lib.mjs';

const { app, w, errors } = await launchApp({ profile: 'profile-entrybar' });
await w.getByRole('button', { name: '연결 안내 보기' }).waitFor({ timeout: 10000 });

const region = await w.evaluate(() => {
  const el = document.elementFromPoint(window.innerWidth / 2, 10);
  let x = el;
  while (x && getComputedStyle(x).getPropertyValue('-webkit-app-region') !== 'drag') x = x.parentElement;
  return { found: !!x, h: x ? x.getBoundingClientRect().height : 0 };
});
ok(region.found && region.h >= 32, `로그인 화면 맨 위 가운데가 창 끌기 영역 (높이 ${region.h}px)`);
for (const name of ['최소화', '최대화', '닫기']) ok(await w.getByRole('button', { name, exact: true }).isVisible(), `로그인 화면에 [${name}] 버튼`);
ok((await w.getByRole('button', { name: '압정' }).count()) === 0, '로그인 화면에는 압정 버튼 없음');

// 로그인 카드가 끌기 띠 아래로 들어가지 않는지 (띠 영역은 클릭이 창 끌기로 가므로 버튼이 가려지면 안 됨)
const cardTop = await w.evaluate(() => document.querySelector('h1')?.closest('.rounded-card')?.getBoundingClientRect().top ?? -1);
ok(cardTop >= 40, `로그인 카드가 끌기 띠(40px) 아래에서 시작 (${Math.round(cardTop)}px)`);

// 가상 화면(xvfb)에는 창 관리자가 없어 실제 최대화·최소화가 되지 않으므로, 버튼이 창에 명령을 보내는지만 본다
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows().find((x) => x.isVisible());
  globalThis.__calls = [];
  win.maximize = () => globalThis.__calls.push('maximize');
  win.minimize = () => globalThis.__calls.push('minimize');
});
await w.getByRole('button', { name: '최대화', exact: true }).click();
await w.getByRole('button', { name: '최소화', exact: true }).click();
await w.waitForTimeout(300);
const calls = await app.evaluate(() => globalThis.__calls);
ok(calls.includes('maximize') && calls.includes('minimize'), `[최대화]·[최소화]가 창에 전달됨 (${calls.join(', ')})`);
await w.screenshot({ path: out('login-bar.png') });

// 안내 창을 열어도 닫기 버튼이 끌기 띠에 가려지지 않는지
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.isVisible()).setSize(1000, 600));
await w.waitForTimeout(400);
await w.getByRole('button', { name: '연결 안내 보기' }).click();
await w.waitForTimeout(400);
const dialogTop = await w.getByRole('dialog').boundingBox();
ok(dialogTop && dialogTop.y >= 40, `낮은 창(600px)에서 안내 창이 끌기 띠 아래에서 시작 (${Math.round(dialogTop?.y ?? 0)}px)`);
await w.screenshot({ path: out('guide-low-window.png') });
ok(errors.length === 0, `화면 오류 없음 (${errors.join(' / ')})`);
await app.close();
