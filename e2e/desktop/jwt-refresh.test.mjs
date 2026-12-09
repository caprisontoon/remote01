// 크루 후원 토큰 만료(401) → 로그인 세션으로 새 토큰을 받아 다시 요청. 세션까지 만료되면 갱신 실패를 기록
import { ok, FAKE, launchApp, loginToFake, layoutOf, exportLog, bodyText } from '../lib.mjs';

const { app, w } = await launchApp({ layout: layoutOf({ crew: { x: 0, y: 0, w: 1, h: 1 } }) });
await loginToFake(app, w, { settleMs: 5000 });
const refocus = () => w.evaluate(() => window.dispatchEvent(new Event('focus'))); // 크루 정보를 다시 받게 한다

// 서버에서 토큰이 바뀜 (이전 토큰은 401)
await fetch(`${FAKE}/__jwt?v=NEWJWT999`);
await refocus();
await w.waitForTimeout(2500);
const txt = await bodyText(w);
ok(!txt.includes('HTTP 401') && !txt.includes('로그인이 만료'), '401 오류 안내 없음');
let { json: log } = await exportLog(app, w);
ok(log.entries.some((e) => e.text.includes('로그인 토큰이 만료되어 새로 받았습니다')), '기록: 로그인 토큰이 만료되어 새로 받았습니다');
const crewReqs = log.entries.filter((e) => e.kind === 'http' && e.text.includes('/crewdonation/')).slice(0, 3).map((e) => e.text.replace(FAKE, ''));
ok(crewReqs.some((t) => t.includes('→ 200')), `새 토큰으로 다시 보낸 크루 요청 성공: ${crewReqs.join(' | ')}`);

// 서버 토큰을 또 바꾸고 로그인 세션 쿠키도 없앰 → 갱신 실패
await fetch(`${FAKE}/__jwt?v=OTHER`);
await app.evaluate(({ session }) => session.fromPartition('persist:toona-server').clearStorageData({ storages: ['cookies'] }));
await refocus();
await w.waitForTimeout(2500);
({ json: log } = await exportLog(app, w));
ok(log.entries.some((e) => e.text.includes('로그인 토큰 갱신 실패')), '세션까지 만료: 기록에 갱신 실패');
await app.close();
