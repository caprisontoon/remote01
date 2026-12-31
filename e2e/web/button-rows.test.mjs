// 나란한 칸 배치가 무너지지 않는지 (2.17.18): 투표 만들기의 시·분·초는 한 줄, 럭키박스 번호와 [선택]은 카드 폭을 꽉 채운다
import { ok, launchBrowser, openWeb, layoutOf, VIEWPORT, out } from '../lib.mjs';

const browser = await launchBrowser();
const p = await browser.newPage({ viewport: VIEWPORT });
await openWeb(p, { layout: layoutOf({ pending: { x: 0, y: 0, w: 0.35, h: 1 }, vote: { x: 0.35, y: 0, w: 0.35, h: 1 }, volume: { x: 0.7, y: 0, w: 0.3, h: 1 } }), settings: { language: 'ko', theme: 'light' } });

const vote = p.getByRole('region', { name: '투표' });
const boxes = await Promise.all(['시간', '분', '초'].map((name) => vote.getByLabel(name, { exact: true }).boundingBox()));
ok(boxes.every((b) => Math.abs(b.y - boxes[0].y) < 1), '투표 시간의 시·분·초가 한 줄');
ok(boxes.every((b) => b.width >= 50), `시·분·초 칸이 충분히 넓음 (${boxes.map((b) => Math.round(b.width)).join('·')}px)`);

const pending = p.getByRole('region', { name: '대기 중인 후원' });
const card = await pending.getByRole('listitem').filter({ hasText: '럭키박스' }).boundingBox();
const number = await pending.getByRole('button', { name: '1', exact: true }).boundingBox();
const pick = await pending.getByRole('button', { name: '선택', exact: true }).boundingBox();
ok(pick.width > card.width * 0.85, '럭키박스 [선택] 버튼이 카드 폭을 채움');
ok(number.width > card.width * 0.1, `럭키박스 번호 버튼이 누르기 쉬운 폭 (${Math.round(number.width)}px)`);
await p.screenshot({ path: out('rows.png') });
await browser.close();
