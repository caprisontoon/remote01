// 시작 팝업 순서: 광고(배너) → 투네애드 약관 동의 → 기프트 도착
import { ok, FAKE, launchApp, loginToFake, captureOpenExternal, openedUrls, bodyText, fake, out } from '../lib.mjs';

await fake('/__popups?on=1');
const { app, w } = await launchApp();
await captureOpenExternal(app);
await loginToFake(app, w, { settleMs: 6000 });

// 1) 광고 팝업
const ad = w.getByRole('dialog', { name: '광고' });
ok((await ad.count()) === 1, '광고 팝업이 먼저 뜸');
ok((await ad.locator('img').getAttribute('src')).includes('banner1.png'), '서버 배너 이미지 (banner1)');
await ad.getByRole('button', { name: '다음' }).click();
await w.waitForTimeout(200);
ok((await ad.locator('img').getAttribute('src')).includes('banner2.png'), '좌우 넘기기 (banner2)');
await ad.getByRole('button', { name: '광고 새 창' }).click();
await w.waitForTimeout(200);
ok((await openedUrls(app)).includes('https://toon.at/event/2'), '배너 누르면 링크 새 창');
await w.screenshot({ path: out('pop-1-ad.png') });
await ad.getByLabel('오늘 하루 열지 않음').check();
await ad.getByRole('button', { name: '닫기' }).click();
await w.waitForTimeout(400);
ok(Number(await w.evaluate(() => localStorage.getItem('toona.adHiddenUntil'))) > Date.now(), '오늘 하루 열지 않음 저장');

// 2) 투네애드 약관
const terms = w.getByRole('dialog', { name: '투네애드 서비스 약관 동의' });
ok((await terms.count()) === 1, '광고 팝업을 닫으면 투네애드 약관 팝업');
await w.waitForTimeout(500);
const termsText = await terms.innerText();
ok(termsText.includes('투네애드 이용약관') && termsText.includes('라이선스는 1사업자'), '약관 본문·주의사항 표시');
await w.screenshot({ path: out('pop-2-terms.png') });
const agree = terms.getByRole('button', { name: /동의하기/ });
await agree.click();
await w.waitForTimeout(200);
ok((await terms.innerText()).includes('서비스 이용 약관에 동의해주세요.'), '체크 없이 동의 → 약관 동의 안내');
await terms.getByLabel('서비스 이용 약관 동의').check();
await agree.click();
await w.waitForTimeout(200);
ok((await terms.innerText()).includes('주의사항을 확인해주세요.'), '주의사항 체크 안내');
await terms.getByLabel('주의사항을 확인하였습니다.').check();
await agree.click();
await w.waitForTimeout(1500);
const pop = await fake('/__pop');
ok(pop.agree[0]?.agree === 'Y' && pop.agree[0]?.plain === '""' && pop.agree[0]?.linktag === 'devtag', `광고 서버: PUT /creator/area?agree=Y, 암호 헤더 복호화 "", 링크태그 devtag (${JSON.stringify(pop.agree[0])})`);
ok(pop.alertChange[0] === '1', '알림 설정 변경 /toonaad/alert/change/{hash}/1');
ok((await bodyText(w)).includes('투네애드 서비스 약관에 동의하셨습니다: 동의 일시'), '동의 완료 안내');

// 3) 기프트 도착
const delivery = w.getByRole('dialog', { name: '기프트후원이 도착했어요!' });
ok((await delivery.count()) === 1, '이어서 기프트 도착 팝업');
const dt = await delivery.innerText();
ok(/미사용 아이템\s*3/.test(dt) && /3일 남은 아이템\s*1/.test(dt) && /작성 가능한 후기\s*2/.test(dt), '미사용 3 · 유효기간 3일 1 · 후기 2');
await w.screenshot({ path: out('pop-3-delivery.png') });
await delivery.getByLabel('7일 동안 열지 않음').check();
await delivery.getByRole('button', { name: '닫기' }).click();
await w.waitForTimeout(600);
ok((await fake('/__pop')).block[0] === '7', '7일 동안 열지 않음 → set/popup_block block_days=7');
ok((await w.getByRole('dialog').count()) === 0, '팝업 모두 닫힘');
await app.close();
