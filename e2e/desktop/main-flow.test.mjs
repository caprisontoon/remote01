// 기본 흐름: 서버 로그인 화면 → 가짜 서버 로그인 → 후원 목록 → 일시 정지 · 볼륨 · 실시간 후원 · 다시 재생 · 차단
//          → 연동 기록 저장(민감 정보 없음) → 서버가 연결을 끊으면(4001) 로그인 화면으로
import { ok, FAKE, HASH, JWT, launchApp, loginToFake, fake, fakeLog, exportLog, bodyText, out } from '../lib.mjs';

const { app, w, errors } = await launchApp();

// 1) 목업 로그인 화면 → 직원용 띠의 [개발 서버로 전환] → 서버 로그인 화면 (기본 주소 dev.toon.at)
await w.getByRole('button', { name: '개발 서버로 전환', exact: true }).click();
await w.waitForTimeout(1500);
ok((await w.getByText('dev.toon.at').count()) > 0, '서버 로그인 화면에 기본 서버 주소(dev.toon.at) 표시');
await w.screenshot({ path: out('1-server-login.png') });

// 2) 가짜 서버로 로그인
const { loginUrl, loginWindowClosed } = await loginToFake(app, w);
ok(loginUrl.startsWith(`${FAKE}/streamer/login`), `로그인 창이 서버 로그인 페이지를 엶 (${loginUrl})`);
ok(loginWindowClosed, '로그인하면 로그인 창이 닫힘');
await w.screenshot({ path: out('2-ready.png') });

let text = await bodyText(w);
ok(text.includes('개발시청자<A>'), '후원 목록: 이름의 $1A$2 를 <A> 로 풀어 표시');
ok(text.includes('테스트 영상'), '후원 목록: 영상 후원 제목 표시');
const notices = await fake('/service/notice');
ok(text.includes(notices[0].title), `상단 바에 서버 공지(첫 공지) 표시: ${notices[0].title}`);

// 3) 알림 일시 정지 → 서버 요청 (로그인 토큰·쿠키를 함께 보냄)
await w.locator('button[aria-pressed]').filter({ hasText: /일시/ }).first().click()
  .catch(() => w.getByRole('button', { name: /알림 일시 정지/ }).first().click());
await w.waitForTimeout(800);
let log = await fakeLog();
const pauses = log.filter((x) => x.path.includes('/alert/switch/')).map((x) => x.body);
ok(pauses.includes('type=alert_pause&on=1'), `일시 정지 요청 type=alert_pause&on=1 (${JSON.stringify(pauses)})`);
ok(log.some((x) => x.auth === `Bearer ${JWT}`), '요청에 로그인 토큰(Bearer) 포함');
ok(log.some((x) => x.cookie), '요청에 로그인 쿠키 포함');

// 4) 볼륨 위젯: 서버 설정값 반영 → 다른 기기에서 바꾼 값 반영 → 여기서 바꾸면 서버로 요청
await w.getByRole('button', { name: '볼륨 제어' }).first().click();
await w.waitForTimeout(600);
ok((await w.getByLabel('TTS 볼륨').inputValue()) === '31', 'TTS 볼륨 = 서버 설정 31');
ok((await w.getByLabel('음성 볼륨').inputValue()) === '44', '음성 볼륨 = 서버 설정 44');
await fake('/__push?k=remote&code=210&value=12');
await w.waitForTimeout(500);
ok((await w.getByLabel('TTS 볼륨').inputValue()) === '12', '다른 기기에서 바꾼 TTS 볼륨(12) 반영');
await w.getByLabel('뽑기 볼륨').fill('66');
await w.waitForTimeout(900);
log = await fakeLog();
const volumes = log.filter((x) => x.path.includes('/alert/volume/')).map((x) => x.body);
ok(volumes.includes('type=roulette_v2_volume&volume=66'), `뽑기 볼륨 요청 type=roulette_v2_volume&volume=66 (${JSON.stringify(volumes)})`);

// 5) 실시간 후원 (웹소켓)
await fake('/__push?k=donation');
await w.waitForTimeout(700);
ok((await bodyText(w)).includes('웹소켓으로 왔어요'), '실시간 후원이 목록에 들어옴');

// 6) 다시 재생 · 차단 (행에 마우스를 올리면 버튼이 보인다)
await w.keyboard.press('Escape');
await w.waitForTimeout(300);
const row = w.getByText('첫 후원입니다').first();
await row.hover();
await w.waitForTimeout(300);
await w.getByRole('button', { name: '재생', exact: true }).first().click({ force: true });
await w.waitForTimeout(600);
await row.hover();
await w.waitForTimeout(300);
const blockBtn = w.getByRole('button', { name: '차단', exact: true }).first();
ok((await blockBtn.count()) > 0, '행에 [차단] 버튼이 보임');
if (await blockBtn.count()) {
  await blockBtn.click({ force: true });
  await w.waitForTimeout(400);
  const confirm = w.getByRole('button', { name: /^(차단|확인)$/ }).last();
  if (await confirm.count()) await confirm.click().catch(() => {});
  await w.waitForTimeout(600);
}
log = await fakeLog();
const replays = log.filter((x) => x.path.includes('/alert/replay/'));
ok(replays.length === 1 && replays[0].method === 'POST', `다시 재생 요청 POST /alert/replay/ (${replays.map((x) => x.path).join(', ')})`);
const blocks = log.filter((x) => x.path.includes('/block/donator/')).map((x) => x.path);
ok(blocks.length === 1 && blocks[0].includes('block=1') && blocks[0].includes('acc=viewer01%40gmail.com'), `차단 요청 block=1&acc=viewer01@gmail.com (${JSON.stringify(blocks)})`);
await w.screenshot({ path: out('3-after.png') });

// 7) 설정 > 투네이션 연동 화면
await w.getByRole('button', { name: '설정' }).first().click().catch(() => {});
await w.waitForTimeout(500);
await w.getByRole('button', { name: '투네이션 연동' }).click().catch(() => {});
await w.waitForTimeout(500);
await w.screenshot({ path: out('4-settings.png') });
await w.keyboard.press('Escape');

// 7-1) 연동 기록 저장: 기록이 있고 hash·토큰은 들어 있지 않아야 한다
const ex = await exportLog(app, w);
ok(ex.result?.ok === true, '연동 기록 저장 성공');
ok(ex.json.entries.length > 0, `연동 기록 ${ex.json.entries.length}줄`);
ok(!ex.text.includes(HASH), '연동 기록에 hash가 없음');
ok(!ex.text.includes(JWT), '연동 기록에 로그인 토큰이 없음');

// 8) 서버가 4001로 끊음 → 로그인 화면
await fake('/__push?k=kick');
await w.waitForTimeout(1500);
ok((await w.getByRole('button', { name: '투네이션 로그인' }).count()) > 0, '서버가 연결을 4001로 끊으면 로그인 화면으로');
await w.screenshot({ path: out('5-kicked.png') });

log = await fakeLog();
const wsAuth = JSON.parse(log.find((x) => x.method === 'WS')?.body ?? 'null');
ok(wsAuth?.auth === HASH && wsAuth?.service === 'alertcontroller', `실시간 연결 인증 ${JSON.stringify(wsAuth)}`);
ok(errors.length === 0, `화면 오류 없음 ${errors.length ? JSON.stringify(errors) : ''}`);
await app.close();
