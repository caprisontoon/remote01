// 좁은 창의 상단 줄: 아이콘 옆 앱 이름이 온전히 보이고, 자리가 없으면 잘리지 않고 통째로 숨는지 (2.17.23)
import { ok, launchApp, loginToFake, out } from '../lib.mjs';

const { app, w } = await launchApp({ profile: 'profile-app-name' });
await loginToFake(app, w);
const header = w.locator('header').first();

const setWidth = async (width) => {
  await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setBounds({ x: 50, y: 50, width, height: 600 }), width);
  await w.waitForTimeout(500);
};
/** 이름이 보이는 방식: 'full'(온전히) | 'hidden'(통째로 숨음) | 'cut'(잘림) */
const nameState = () => header.getByText('투네이션 리모컨', { exact: true }).evaluate((name) => {
  const box = name.parentElement.getBoundingClientRect();
  const text = name.getBoundingClientRect();
  if (text.top >= box.bottom - 1) return 'hidden';
  return text.right <= box.right + 1 && text.bottom <= box.bottom + 1 ? 'full' : 'cut';
});
const fits = () => header.evaluate((el) => el.scrollWidth <= el.clientWidth);

for (const width of [400, 620]) {
  await setWidth(width);
  ok((await nameState()) === 'full' && (await fits()), `${width}px: 이름이 온전히 보이고 버튼이 밀려나지 않음`);
  await w.screenshot({ path: out(`app-name-${width}.png`) });
}

// 글자 크기를 크게 하면(설정의 텍스트 크기) 버튼도 커져 이름 자리가 모자란다
await setWidth(400);
const iconWidth = () => header.locator('img').first().evaluate((el) => el.getBoundingClientRect().width);
await w.evaluate(() => { document.documentElement.style.fontSize = '150%'; });
await w.waitForTimeout(300);
ok((await nameState()) !== 'cut' && (await fits()), `큰 글자: 이름이 잘린 채 보이지 않음 (${await nameState()})`);
const withName = await iconWidth();
await header.getByText('투네이션 리모컨', { exact: true }).evaluate((name) => { name.parentElement.style.display = 'none'; });
ok((await iconWidth()) <= withName, '큰 글자: 숨은 이름이 아이콘 자리를 빼앗지 않음');
await w.screenshot({ path: out('app-name-large.png') });
await app.close();
