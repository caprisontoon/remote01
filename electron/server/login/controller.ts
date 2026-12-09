// 로그인 방법 'controller': 웹 리모컨 주소(https://<서버>/widget/controller/<알림창 해시>)로 연결.
// 주소 속 해시는 로그인 세션의 알림창 해시와 같은 값이라, 이것만으로 기존 API(일시정지·볼륨 등)를 쓸 수 있다.
// 로그인 토큰(JWT)은 없어서 크루 후원처럼 통합 API가 필요한 기능은 웹 로그인이 있어야 한다.
// 주소 안의 서버로 서버 주소가 바뀐다 (운영 toon.at 주소를 넣으면 운영 서버로).
// 설정 > 투네이션 연동의 '웹 리모컨 주소로 연결'도 이 방법을 쓴다 (LOGIN_METHODS와 관계없이).
import { fillPath, parseControllerUrl, type LoginResult } from '../../../src/api/toonaServer';
import { DATA_PATHS } from '../endpoints';
import { normalizeHost } from '../urlRules';
import type { LoginContext, LoginMethod } from './types';

export const controllerLogin: LoginMethod = {
  id: 'controller',
  label: '웹 리모컨 주소로 연결',
  run: (ctx, input) => loginWithController(ctx, typeof input === 'string' ? input : ''),
};

/** 주소의 서버에 알림 목록을 요청해 보고, 목록이 오면 그 해시를 세션으로 저장한다 */
async function loginWithController(ctx: LoginContext, input: string): Promise<LoginResult> {
  const c = parseControllerUrl(input);
  if (!c) return { ok: false, error: '웹 리모컨 주소(https://…/widget/controller/…)를 확인해 주세요.' };
  if (normalizeHost(c.host) !== c.host) return { ok: false, error: '웹 리모컨 주소는 https:// 주소여야 합니다.' };
  try {
    // 확인이 끝나기 전에는 서버 주소·세션을 바꾸지 않는다 (실패하면 그대로, 지금 실시간 연결도 그대로).
    // 아직 세션에 없는 해시라 기록에서 가리도록 secrets로 넘기고, 로그인 토큰은 보내지 않는다
    const r = await ctx.request(c.host + fillPath(DATA_PATHS.alertList, { hash: c.hash }), { extraBase: c.host, noAuth: true, secrets: [c.hash] });
    const ok = r.status === 200 && !!r.body && typeof r.body === 'object' && Array.isArray((r.body as { list?: unknown }).list);
    if (!ok) throw new Error(r.status === 200 ? '알림 목록을 받지 못했습니다. 주소를 확인해 주세요.' : `서버 응답 ${r.status}`);
  } catch (e) {
    return { ok: false, error: `연결하지 못했습니다: ${(e as Error).message}` };
  }
  ctx.finishLogin({ hash: c.hash, method: 'controller' }, { host: c.host });
  ctx.log(`연결 성공 (웹 리모컨 주소, ${c.host})`);
  return { ok: true };
}
