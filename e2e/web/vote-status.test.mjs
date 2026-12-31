// 투표 상태 표시와 하단 버튼 (2.17.14):
// Dock의 진행(빨강)·정지(주황)·예약(보라)이 서로 다른 색인지, 칸이 좁고 글자가 커도 버튼 글자가 버튼 밖으로 나가지 않는지
import { ok, note, launchBrowser, openWeb, layoutOf, VIEWPORT, out } from '../lib.mjs';

const browser = await launchBrowser();
const NARROW = { donations: { x: 0, y: 0, w: 0.8, h: 1 }, vote: { x: 0.8, y: 0, w: 0.2, h: 1 } };

/** 투표를 만들어 시작한다. reserveAt을 주면 예약 */
async function startVote(p, reserveAt) {
  const vote = p.getByRole('region', { name: '투표' });
  await vote.getByPlaceholder('투표 이름을 입력해 주세요.').fill('점심 메뉴');
  await vote.getByLabel('분', { exact: true }).fill('5');
  await vote.getByLabel('투표 항목 1').fill('김밥');
  await vote.getByLabel('투표 항목 2').fill('라면');
  if (reserveAt) {
    await vote.getByRole('switch', { name: '투표 시작 예약' }).click();
    await vote.getByLabel('예약 시각').fill(reserveAt);
  }
  await vote.getByRole('button', { name: '투표 시작', exact: true }).click();
  await p.waitForTimeout(500);
  return vote;
}
const tagColor = (p, text) => p.getByRole('navigation', { name: '리모컨 Dock' }).getByText(text, { exact: true }).evaluate((el) => getComputedStyle(el).backgroundColor);
/** 글자가 버튼 폭을 넘거나 버튼끼리 겹친 개수 */
const overflowing = (vote) =>
  vote.locator('.action-row').evaluate((row) => {
    const buttons = [...row.querySelectorAll('button')];
    const right = row.getBoundingClientRect().right;
    return buttons.filter((b) => b.scrollWidth > b.clientWidth || b.getBoundingClientRect().right > right).length;
  });

for (const textScale of [100, 150]) {
  const p = await browser.newPage({ viewport: VIEWPORT });
  await openWeb(p, { layout: layoutOf(NARROW), settings: { language: 'ko', dockPinned: true, theme: 'dark', textScale } });
  const vote = await startVote(p);
  const running = await tagColor(p, '진행');
  ok((await overflowing(vote)) === 0, `좁은 칸, 글자 ${textScale}%: 진행 중 버튼 글자가 넘치지 않음`);
  const timeOut = await vote.getByLabel('투표 시간 초').evaluate((el) => el.getBoundingClientRect().right > el.closest('section.rounded-card').getBoundingClientRect().right);
  ok(!timeOut, `좁은 칸, 글자 ${textScale}%: 투표 시간 칸이 카드 밖으로 나가지 않음`);
  await p.screenshot({ path: out(`running-${textScale}.png`) });
  await vote.getByRole('button', { name: '투표 정지' }).click();
  const paused = await tagColor(p, '정지');
  ok((await overflowing(vote)) === 0, `좁은 칸, 글자 ${textScale}%: 정지 중 버튼 글자가 넘치지 않음`);
  await vote.getByRole('button', { name: '투표 종료' }).click();
  await p.getByRole('alertdialog').getByRole('button', { name: '투표 종료' }).click();
  const tomorrow = new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 16);
  await startVote(p, tomorrow);
  const reserved = await tagColor(p, '예약');
  ok((await overflowing(vote)) === 0, `좁은 칸, 글자 ${textScale}%: 예약 중 버튼 글자가 넘치지 않음`);
  await p.screenshot({ path: out(`reserved-${textScale}.png`) });
  note(`진행 ${running} · 정지 ${paused} · 예약 ${reserved}`);
  ok(new Set([running, paused, reserved]).size === 3 && running === 'rgb(240, 68, 56)', '진행은 빨강, 셋이 서로 다른 색');
  await p.close();
}
await browser.close();
