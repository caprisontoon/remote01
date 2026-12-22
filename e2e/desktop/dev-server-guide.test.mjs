// 로그인 전 화면의 개발 서버 연결 안내 (설치형 전용, 2.17.6)
//  - 체험용 로그인 화면 아래 직원용 띠가 보이고, [연결 안내 보기]로 5단계 안내 창이 열린다
//  - 개발 서버 로그인 화면의 [연결 안내 보기]는 3단계(로그인)부터 연다
//  - 안내 창의 [지금 개발 서버로 전환]을 누르면 개발 서버 로그인 화면으로 바뀐다
import { ok, launchApp, out } from '../lib.mjs';

const { app, w, errors } = await launchApp({ profile: 'profile-guide' });

const banner = w.getByText('투네이션 직원용 · 개발 서버 연결');
await banner.waitFor({ timeout: 10000 }).catch(() => {});
ok(await banner.isVisible(), '체험용 로그인 화면 아래에 직원용 띠가 보임');
await w.screenshot({ path: out('1-login-banner.png') });

await w.getByRole('button', { name: '연결 안내 보기' }).click();
const dialog = w.getByRole('dialog', { name: '개발 서버 연결 안내' });
await w.waitForTimeout(400);
ok(await dialog.isVisible(), '[연결 안내 보기]로 안내 창이 열림');
const titles = [];
for (let i = 0; i < 5; i++) {
  titles.push((await dialog.locator('h3').innerText()).trim());
  await w.waitForTimeout(300);
  await w.screenshot({ path: out(`2-step${i + 1}.png`) });
  if (i < 4) await dialog.getByRole('button', { name: /다음/ }).click();
}
ok(titles.join('|') === '1.준비|2.개발 서버로 전환|3.로그인|4.연결 확인|5.문제가 생기면', `[다음]으로 5단계를 차례로 봄 (${titles.join(' / ')})`);
await dialog.getByRole('button', { name: '닫기' }).last().click();
await w.waitForTimeout(300);
ok(!(await dialog.isVisible()), '마지막 단계의 [닫기]로 닫힘');

// 좁은 창(400px)에서도 안내 창이 화면 안에 들어오는지
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.isVisible()).setSize(420, 700));
await w.waitForTimeout(400);
await w.getByRole('button', { name: '연결 안내 보기' }).click();
await w.waitForTimeout(400);
const box = await dialog.boundingBox();
const vw = await w.evaluate(() => window.innerWidth);
ok(box && box.x >= 0 && box.x + box.width <= vw + 1, `좁은 창에서도 안내 창이 가로로 넘치지 않음 (창 ${vw}px, 안내 ${Math.round(box?.width ?? 0)}px)`);
await w.screenshot({ path: out('3-narrow.png') });
await dialog.getByRole('button', { name: /다음/ }).click();
await dialog.getByRole('button', { name: '지금 개발 서버로 전환' }).click();
await w.waitForTimeout(1800);
ok((await w.getByText('dev.toon.at').count()) > 0, '안내 창의 [지금 개발 서버로 전환]으로 개발 서버 로그인 화면이 됨');

await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.isVisible()).setSize(1280, 800));
await w.waitForTimeout(300);
await w.getByRole('button', { name: '연결 안내 보기' }).click();
await w.waitForTimeout(400);
ok((await dialog.locator('h3').innerText()).trim() === '3.로그인', '개발 서버 로그인 화면의 [연결 안내 보기]는 3단계(로그인)부터 열림');
ok(await dialog.getByText('지금 개발 서버 로그인 화면이에요', { exact: false }).count() === 0, '3단계에는 전환 버튼이 없음');
await dialog.getByRole('button', { name: /이전/ }).click();
ok(await dialog.getByText('지금 개발 서버 로그인 화면이에요', { exact: false }).isVisible(), '이미 개발 서버면 2단계에 전환 버튼 대신 완료 표시');
await w.screenshot({ path: out('4-server-login-guide.png') });
ok(errors.length === 0, `화면 오류 없음 (${errors.join(' / ')})`);
await app.close();
