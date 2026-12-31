// 퀵 제어는 칸이 넓어도 탭 [알림/그림/뽑기] + 버튼 두 개 구조를 지키는지, 다른 탭의 일시 정지가 주황 점으로 보이는지 (2.17.12)
import { ok, launchBrowser, openWeb, layoutOf, VIEWPORT, out } from '../lib.mjs';

const browser = await launchBrowser();
const p = await browser.newPage({ viewport: VIEWPORT });
await openWeb(p, { layout: layoutOf({ donations: { x: 0, y: 0, w: 1, h: 0.75 }, quick: { x: 0, y: 0.75, w: 1, h: 0.25 } }), settings: { language: 'ko' } });
const quick = p.getByRole('region', { name: '퀵 제어' });

ok((await quick.getByRole('tab').count()) === 3, '창 전체 폭에서도 탭 3개');
ok((await quick.getByRole('button', { name: /일시 정지|스킵/ }).count()) === 2, '버튼은 [일시 정지]·[스킵] 두 개');
await quick.getByRole('tab', { name: '그림' }).click();
await quick.getByRole('button', { name: '그림 일시 정지' }).click();
await quick.getByRole('tab', { name: '알림' }).click();
ok((await quick.getByRole('tab', { name: /그림/ }).getByLabel('일시 정지 중').count()) === 1, '다른 탭을 봐도 정지 중인 그림 탭에 표시가 남음');
await p.screenshot({ path: out('quick.png') });
await browser.close();
