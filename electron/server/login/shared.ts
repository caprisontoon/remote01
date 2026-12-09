// 로그인 방법의 이름과 입력 모양 — 메인 프로세스(electron/)와 화면(src/platform.ts, src/shell/Entry.tsx)이 함께 쓴다.
// 화면 쪽에서도 가져가므로 이 파일에는 타입과 단순한 상수만 둔다 (electron 모듈·Node 모듈을 가져오면 화면 빌드가 깨진다).

/**
 * 로그인 방법 이름.
 *  - web: 투네이션 웹 로그인 창 (아이디·SNS·캡차는 웹페이지가 처리)
 *  - controller: 웹 리모컨 주소(…/widget/controller/<해시>) 붙여 넣기
 *  - password: 앱 안에서 아이디·비밀번호 로그인 (기존 설치형 앱 방식, 실서버 확인 전)
 * 새 방법을 더하려면 여기에 이름을 넣고 electron/server/login/에 모듈을 만든다 (login/index.ts 설명 참고).
 */
export type LoginMethodId = 'web' | 'controller' | 'password';

/** 로그인 화면에 보여 줄 방법 하나 (server.loginMethods()가 돌려준다) */
export interface LoginMethodInfo {
  id: LoginMethodId;
  /** 버튼에 쓰는 이름 */
  label: string;
}

/** password 방법의 입력 */
export interface PasswordLoginInput {
  username: string;
  password: string;
}

/** 저장된 로그인 세션이 어떤 방법으로 만들어졌는지. apikey는 2.6.x까지의 API 키 로그인 (예전에 저장된 세션 호환용) */
export type SessionMethod = LoginMethodId | 'apikey';

/** 사용자가 로그인 창(캡차 창 포함)을 직접 닫았을 때의 결과 문구. 화면은 이 문구면 오류 안내를 띄우지 않는다 */
export const LOGIN_CANCELLED = '로그인 창을 닫았습니다.';
