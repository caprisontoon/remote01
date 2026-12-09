// 통합 알림창 "지금 재생 중" 강조 (LIVEQ: 패킷에 시각이 없는 실제 알림창처럼 받은 순서대로 재생)
// 같은 후원자·같은 금액 후원 3건이 연달아 와도, 재생 중인 그 한 건만 정확히 강조되는지 확인한다.
import { ok, FAKE, launchApp, loginToFake, layoutOf, out } from '../lib.mjs';
import { watchPlayingRows } from './alertbox.mjs';

const { app, w } = await launchApp({
  layout: layoutOf({ donations: { x: 0, y: 0, w: 1, h: 1 } }),
  settings: { serverAlertbox: `${FAKE}/widget/alertbox/LIVEQ` },
});
await loginToFake(app, w, { settleMs: 5000 });

for (let i = 0; i < 3; i++) {
  await fetch(`${FAKE}/__push?k=donation`);
  await w.waitForTimeout(250);
}
const r = await watchPlayingRows(w, { rounds: 35 });
ok(r.seen === 3, `같은 후원자·금액 3건을 하나씩 정확히 강조 (서로 다른 ${r.seen}건, 일치 ${r.right}/${r.checks})`);
ok(r.wrong === 0, `잘못된 행 강조 없음 (${r.wrong})`);
await w.screenshot({ path: out('alertbox-queue.png') });
await app.close();
