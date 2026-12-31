// 언어 바꾸기: 설정에서 고르면 새로 고침 없이 바로 바뀌고(html lang 포함), 한국어로 되돌리면 원문 복원.
// 영어로 둔 채 시간이 지나도 새로 그려지는 글자(“방금” 같은 시간 표시)가 계속 번역되는지
import { ok, note, launchBrowser, openWeb, layoutOf, bodyText, VIEWPORT, out } from '../lib.mjs';

const browser = await launchBrowser();
const p = await browser.newPage({ viewport: VIEWPORT });
await openWeb(p, { layout: layoutOf({ donations: { x: 0, y: 0, w: 1, h: 1 } }), settings: { language: 'ko' } });
const has = async (t) => (await bodyText(p)).includes(t);

ok(await has('후원 리스트'), '한국어로 시작');
await p.getByRole('button', { name: '설정', exact: true }).first().click();
await p.waitForTimeout(400);
const languages = [
  ['en', 'Donations', 'en'],
  ['ja', 'ドネーションリスト', 'ja'],
  ['zh-CN', '打赏列表', 'zh-Hans'],
  ['zh-TW', '斗內清單', 'zh-Hant'],
  ['ko', '후원 리스트', 'ko'],
];
for (const [lang, word, htmlLang] of languages) {
  await p.selectOption('#lang', lang);
  await p.waitForTimeout(400);
  ok(await has(word), `${lang}로 바꾸면 바로 "${word}"`);
  ok((await p.evaluate(() => document.documentElement.lang)) === htmlLang, `${lang}: <html lang="${htmlLang}">`);
}
ok(!(await has('Donations')) && (await has('설정')), '한국어로 되돌리면 원문 복원');

// 영어로 두고 8초 기다린 뒤에도 시간 표시가 한국어로 돌아오지 않아야 한다
await p.selectOption('#lang', 'en');
await p.keyboard.press('Escape');
await p.waitForTimeout(8000);
// 목업 후원 메시지에도 "방금"이 들어 있을 수 있으므로, 번역하지 않는 글(translate="no")은 빼고 본다 (2.17.22)
const text = await p.evaluate(() => { const parts = []; const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n = tw.nextNode(); n; n = tw.nextNode()) if (!n.parentElement.closest('[translate=no]')) parts.push(n.nodeValue); return parts.join('\n'); });
ok(text.includes('Just now'), '시간 표시가 영어로 보임');
const leftover = text.match(/방금|\d+\s*(초|분|시간) 전/g) ?? [];
ok(leftover.length === 0, `영어로 두고 8초 뒤에도 시간 표시가 번역된 상태 ${leftover.length ? JSON.stringify(leftover) : ''}`);
// 목업 후원 메시지처럼 사용자가 쓴 글은 번역하지 않는 게 맞다 (참고로만 출력)
const korean = await p.evaluate(() => { const s = new Set(); const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n = tw.nextNode(); n; n = tw.nextNode()) if (/[가-힣]/.test(n.nodeValue) && !n.parentElement.closest('[translate=no]')) s.add(n.nodeValue.trim()); return [...s]; });
note(`영어 화면에 남은 한국어(목업 메시지) ${korean.length}개`);
await p.screenshot({ path: out('language-en.png') });
await browser.close();
