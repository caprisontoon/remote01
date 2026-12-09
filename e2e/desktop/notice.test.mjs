// 공지·알림(종): GET /service/notice → 상단 공지 바(첫 공지) + 알림 목록, 읽음 처리, 다시 켜도 읽음 유지
import { ok, note, launchApp, loginToFake, fake, captureOpenExternal, openedUrls, bodyText, out } from '../lib.mjs';

// 기대값은 가짜 서버가 주는 공지에서 계산한다 (날짜는 이 PC 시간대 기준 YYYY-MM-DD)
const notices = await fake('/service/notice');
const ymd = (sec) => { const d = new Date(sec * 1000); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const [first, second] = notices;

let { app, w } = await launchApp();
await w.evaluate(() => localStorage.setItem('toona.keepLogin', '1')); // 다시 켤 때 자동 로그인
await loginToFake(app, w, { settleMs: 6000 });
await captureOpenExternal(app);

const bar = w.locator('header').getByRole('button').filter({ hasText: '공지' }).first();
ok((await bar.innerText()).includes(first.title), `상단 공지 = 첫 공지 제목 (${first.title})`);
await bar.click();
await w.waitForTimeout(300);
ok((await openedUrls(app)).includes(first.link), '공지 누르면 링크 열기');

const bell = w.getByRole('button', { name: '알림', exact: true });
ok((await bell.innerText()).includes(String(notices.length)), `알림 아이콘 숫자 = 안 읽은 ${notices.length}개`);
await bell.click();
await w.waitForTimeout(300);
const panel = await bodyText(w);
ok(panel.includes(second.title) && panel.includes(ymd(second.time)), `알림 목록: 제목 + 날짜 (${ymd(second.time)})`);
await w.screenshot({ path: out('notice-panel.png') });

await w.getByText(second.title).click();
await w.waitForTimeout(300);
ok((await openedUrls(app)).includes(second.link), '알림 누르면 고객센터 링크');
ok((await bell.innerText()).includes(String(notices.length - 1)), `읽으면 숫자 -1 (${notices.length - 1})`);

// 목록이 닫혀 있으면 다시 열고 [모두 읽음]
await bell.click();
await w.waitForTimeout(200);
if (!(await w.getByRole('button', { name: '모두 읽음' }).count())) { await bell.click(); await w.waitForTimeout(200); }
await w.getByRole('button', { name: '모두 읽음' }).click();
await w.waitForTimeout(300);
ok(!/\d/.test(await bell.innerText()), '[모두 읽음] → 숫자 사라짐');
await app.close();

// 같은 프로필로 다시 켜면 자동 로그인 → 읽음 유지
({ app, w } = await launchApp());
await w.waitForTimeout(8000);
const bell2 = w.getByRole('button', { name: '알림', exact: true });
ok((await bell2.count()) > 0, '다시 켜면 자동 로그인 (알림 아이콘 보임)');
if (await bell2.count()) ok(!/\d/.test(await bell2.innerText()), '다시 켜도 읽음 유지');
else note('자동 로그인이 안 되어 읽음 유지 확인 생략');
await app.close();
