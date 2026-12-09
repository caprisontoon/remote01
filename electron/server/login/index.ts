// 로그인 방법 목록.
//
// 새 로그인 방법을 더하는 법
//  1. shared.ts의 LoginMethodId에 이름을 더한다 (예: 'qr')
//  2. 이 폴더에 모듈을 만든다 (예: qr.ts). LoginMethod 모양({id, label, run})을 내보내고,
//     run(ctx, input)에서 ctx(types.ts LoginContext)만 써서 로그인한 뒤 ctx.finishLogin(세션)을 부른다
//  3. 아래 ALL_LOGIN_METHODS에 넣는다 (빠뜨리면 타입 검사가 알려 준다)
//  4. endpoints.ts의 LOGIN_METHODS에 넣으면 로그인 화면에 보인다
//  5. 입력이 필요한 방법이면 로그인 화면(src/shell/Entry.tsx ServerLogin)에 입력 칸을 더한다
// IPC(server:login)·preload는 고칠 필요 없다.
import { LOGIN_METHODS } from '../endpoints';
import { controllerLogin } from './controller';
import { passwordLogin } from './password';
import type { LoginMethodId, LoginMethodInfo } from './shared';
import type { LoginMethod } from './types';
import { webLogin } from './web';

/** 만들어 둔 모든 로그인 방법 (켜져 있는지는 LOGIN_METHODS가 정한다) */
export const ALL_LOGIN_METHODS: Record<LoginMethodId, LoginMethod> = {
  web: webLogin,
  controller: controllerLogin,
  password: passwordLogin,
};

/** 로그인 화면에 보여 줄 방법 (LOGIN_METHODS 순서) */
export function enabledLoginMethods(): LoginMethodInfo[] {
  return LOGIN_METHODS.map((id) => ({ id, label: ALL_LOGIN_METHODS[id].label }));
}

/** 이름으로 찾기. onlyEnabled면 LOGIN_METHODS에 있는 것만 */
export function findLoginMethod(id: string, onlyEnabled: boolean): LoginMethod | null {
  if (!Object.hasOwn(ALL_LOGIN_METHODS, id)) return null;
  const key = id as LoginMethodId;
  return onlyEnabled && !LOGIN_METHODS.includes(key) ? null : ALL_LOGIN_METHODS[key];
}
