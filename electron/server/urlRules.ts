// 주소 안전 규칙 — 해시·토큰이 엉뚱한 곳이나 평문(http)으로 나가지 않게 막는다.
// 설정 화면에서 받은 서버 주소, 웹소켓 주소, 범용 요청(server.call) 경로를 여기서 확인한다.
// 순수 함수만 있어서 urlRules.test.ts로 시험한다.
import { CALL_PREFIXES } from './endpoints';

/** 이 PC 안의 주소 (테스트용 가짜 서버). 여기만 http·ws를 허용한다 */
const isLoopback = (hostname: string) => hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';

/** 서버 주소를 https://호스트 꼴로 정리한다. https가 아니면(이 PC의 http는 예외) null */
export function normalizeHost(input: string): string | null {
  const s = input.trim();
  // 다른 프로토콜(ftp:// 등)은 https://를 붙여 엉뚱한 호스트로 읽히지 않게 바로 거절한다
  if (!s || (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) && !/^https?:\/\//i.test(s))) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLoopback(u.hostname))) return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

/** 직접 지정한 웹소켓 주소: wss만 (이 PC의 ws는 예외) */
export function isAllowedSocketBase(input: string): boolean {
  try {
    const u = new URL(input);
    return u.protocol === 'wss:' || (u.protocol === 'ws:' && isLoopback(u.hostname));
  } catch {
    return false;
  }
}

/** 범용 요청 주소가 정해진 서버의 허용된 경로인지 (주소를 정리한 최종 경로로 확인) */
export function isAllowedCallUrl(url: string, base: string): boolean {
  try {
    const u = new URL(url);
    return u.origin === new URL(base).origin && CALL_PREFIXES.some((p) => u.pathname.startsWith(p));
  } catch {
    return false;
  }
}

/** 기록용 주소: 호스트와 경로만 (쿼리·해시는 버린다. OAuth code·state 등이 기록에 남지 않게) */
export function hostAndPath(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}`;
  } catch {
    return '(주소 읽기 실패)';
  }
}
