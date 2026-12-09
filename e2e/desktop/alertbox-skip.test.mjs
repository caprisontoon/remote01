// 통합 알림창 "지금 재생 중" 강조 + 스킵 (LIVE2: 실제 알림창의 대기열 구조를 흉내)
// 같은 후원 8건을 연달아 보내고, 재생 중에 스킵 1번 + 알림 사이에 연속 스킵(다음 알림을 버림)을 해도
// 재생 중인 한 건만 정확히 강조되는지 확인한다.
import { ok, FAKE, launchApp, loginToFake, layoutOf, out } from '../lib.mjs';
import { watchPlayingRows } from './alertbox.mjs';

const { app, w } = await launchApp({
  layout: layoutOf({ donations: { x: 0, y: 0, w: 1, h: 1 } }),
  settings: { serverAlertbox: `${FAKE}/widget/alertbox/LIVE2` },
});
await loginToFake(app, w, { settleMs: 5000 });

for (let i = 0; i < 8; i++) {
  await fetch(`${FAKE}/__push?k=donation`);
  await w.waitForTimeout(300);
}
const skip = () => fetch(`${FAKE}/__aboxskip`);
setTimeout(skip, 1200);
setTimeout(() => { skip(); setTimeout(skip, 300); }, 4500);

const r = await watchPlayingRows(w, { rounds: 70 });
ok(r.seen >= 4, `같은 후원자·금액 연타 + 스킵에서 하나씩 정확히 강조 (서로 다른 ${r.seen}건, 일치 ${r.right}/${r.checks})`);
ok(r.wrong === 0, `잘못된 행 강조 없음 (${r.wrong})`);
await w.screenshot({ path: out('alertbox-skip.png') });
await app.close();
