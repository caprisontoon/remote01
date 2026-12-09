// 차단 명령: 서버는 block=숫자만 받는다 ('true'를 보내면 실서버처럼 500). block=1 로 한 번만 보내는지 확인한다.
import { ok, launchApp, loginToFake, fakeLog } from '../lib.mjs';

const { app, w } = await launchApp();
await loginToFake(app, w);

const r = await w.evaluate(() => window.toona.server.command({ name: 'block', on: true, acc: 'viewer01@gmail.com' }));
const blocks = (await fakeLog()).filter((x) => x.path.startsWith('/service/block/')).map((x) => x.path.replace(/HASH\w+/, 'HASH'));
ok(r.status === 200, `차단 명령 응답 HTTP ${r.status}`);
ok(blocks.length === 1 && blocks[0].includes('block=1'), `차단 요청 한 번, block=1 (${JSON.stringify(blocks)})`);
await app.close();
