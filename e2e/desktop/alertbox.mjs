// 알림창 테스트 공통: 가짜 알림창이 지금 재생 중인 후원과 리모컨이 강조한 행(.playing-row)을 계속 비교한다.
// 이 파일은 테스트가 아니다 (.test.mjs가 아니라서 실행기가 고르지 않는다).
import { FAKE, note } from '../lib.mjs';

/**
 * 0.3초마다 rounds번 비교한다.
 * @returns {Promise<{ checks: number, right: number, wrong: number, seen: number }>}
 *   checks 비교한 횟수(재생 중일 때만), right 정확히 그 한 행만 강조, wrong 다른 행 강조·비었는데 강조, seen 정확히 강조된 서로 다른 후원 수
 */
export async function watchPlayingRows(w, { rounds }) {
  let checks = 0, right = 0, wrong = 0;
  const seen = new Set();
  let prev = null, since = 0;
  for (let i = 0; i < rounds; i++) {
    await w.waitForTimeout(300);
    const now = (await (await fetch(`${FAKE}/__aboxget`)).json()).now;
    const rows = await w.locator('.playing-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-id')));
    // 알림창 상태가 바뀐 직후 0.8초(읽기 주기 0.5초 + 전달)는 따라잡는 중이라 판정하지 않는다
    if (now !== prev) { prev = now; since = Date.now(); }
    if (Date.now() - since < 800) continue;
    if (now) {
      checks++;
      if (rows.length === 1 && rows[0].includes(now)) { right++; seen.add(now); }
      else if (rows.length) { wrong++; note(`틀림: 재생 중 ${now}, 강조 ${JSON.stringify(rows)}`); }
    } else if (rows.length) { wrong++; note(`재생 중인 게 없는데 강조: ${JSON.stringify(rows)}`); }
  }
  return { checks, right, wrong, seen: seen.size };
}
