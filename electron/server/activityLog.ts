// 연동 기록: 서버와 주고받은 요청·응답·웹소켓 메시지를 최근 400개까지 메모리에 둔다.
// 로그인이 안 되거나 동작이 이상할 때 사용자가 [연동 기록 저장]으로 파일을 만들어 보내 주면 원인을 찾는 데 쓴다.
// 파일로 나가므로 알림창 해시·로그인 토큰·비밀번호는 넣기 전에 가린다 (maskSecrets + maskFields).
// ToonaServer와 그 부품(http.ts, realtime.ts, 로그인 방법들)이 record()로 남긴다.
import { maskSecrets } from '../../src/api/toonaServer';

export interface LogEntry {
  at: string;
  kind: 'http' | 'ws' | 'info';
  text: string;
  body?: string;
}

export type LogKind = LogEntry['kind'];
/** 기록 남기기. secrets: 지금 세션에는 아직 없지만 가려야 하는 값 (확인 중인 해시·새 토큰 등) */
export type RecordFn = (kind: LogKind, text: string, body?: unknown, secrets?: string[]) => void;

const LOG_MAX = 400;
const BODY_MAX = 8000;

export class ActivityLog {
  private entries: LogEntry[] = [];

  /** currentSecrets: 지금 로그인 세션의 해시·토큰 (기록마다 다시 묻는다. 로그인 전후로 바뀌므로) */
  constructor(private currentSecrets: () => (string | undefined)[]) {}

  record: RecordFn = (kind, text, body, extra = []) => {
    const secrets = [...this.currentSecrets(), ...extra];
    let b: string | undefined;
    if (body !== undefined) {
      b = typeof body === 'string' ? body : JSON.stringify(body);
      if (b.length > BODY_MAX) b = `${b.slice(0, BODY_MAX)}…(${b.length}자 중 ${BODY_MAX}자)`;
      b = maskSecrets(b, secrets);
    }
    this.entries.unshift({ at: new Date().toISOString(), kind, text: maskFields(maskSecrets(text, secrets)), body: b && maskFields(b) });
    if (this.entries.length > LOG_MAX) this.entries.length = LOG_MAX;
  };

  list(): LogEntry[] {
    return this.entries;
  }
}

/**
 * 세션을 받기 전에도 가려지도록, 이름으로 알 수 있는 비밀값을 가린다.
 *  - JSON의 해시·토큰 값: 앞 3글자만 남긴다 (어느 값인지 구별은 되게)
 *  - JSON의 비밀번호: 통째로 가린다 (이스케이프된 따옴표가 있어도 끝까지)
 *  - 주소 속 API 키·웹 리모컨·알림창 해시·itoken: 앞 3글자만 남긴다
 */
export function maskFields(text: string): string {
  return text
    .replace(/("(?:password|passwd|pw)"\s*:\s*)"(?:[^"\\]|\\.)*"/g, '$1"(가림)"')
    .replace(/("(?:hash|toonnation_api_jwt|accessToken|access_token|token|jwt|itoken)"\s*:\s*")([^"]{0,3})[^"]*"/g, '$1$2…(가림)"')
    .replace(/(streamingapp\/v3\/|widget\/controller\/|widget\/alertbox\/)([^/?\s"]{0,3})[^/?\s"]*/g, '$1$2…(가림)')
    .replace(/([?&]itoken=)([^&\s"]{0,3})[^&\s"]*/g, '$1$2…(가림)');
}
