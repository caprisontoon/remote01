// 투네이션 서버로 HTTP 요청 보내기 (메인 프로세스의 net.request — 브라우저 CORS 제약이 없다).
// ToonaServer.request()가 이 함수를 쓰고, 로그인 방법들도 ctx.request로 같은 길을 탄다.
//  - 로그인 쿠키 저장 공간(SERVER_PARTITION)의 쿠키를 함께 보낸다 (기존 앱과 같은 방식)
//  - 로그인 토큰(JWT)이 있으면 Authorization: Bearer로 보낸다 (noAuth면 보내지 않는다)
//  - 정해 둔 서버 주소(bases)로만 보낸다. 해시·토큰이 다른 곳으로 새지 않게
//  - 요청·응답은 연동 기록에 남긴다 (비밀값은 activityLog.ts가 가린다)
import { net, type Session } from 'electron';
import type { HttpResult } from '../../src/api/toonaServer';
import type { RecordFn } from './activityLog';
import { NetTimeoutError, sendRequest } from '../netUtil';

const TIMEOUT_MS = 15_000;

export interface RequestOptions {
  /** 비우면 본문(form·json)이 있을 때 POST, 없으면 GET */
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** 폼 전송 (기존 앱의 qs 방식, encodeForm) */
  form?: Record<string, unknown>;
  /** JSON 전송 */
  json?: unknown;
  headers?: Record<string, string>;
  /** 응답을 파일(바이트)로 받는다 */
  binary?: boolean;
  /** 로그인 토큰을 보내지 않는다 (쿠키로만 로그인 상태를 물을 때, 로그인 요청 자체) */
  noAuth?: boolean;
  /** 아직 저장하지 않은 서버 주소로 보낼 때 그 주소 (웹 리모컨 주소를 확인하는 동안) */
  extraBase?: string;
  /** 기록에서 가릴 값 (아직 세션에 없는 해시·토큰) */
  secrets?: string[];
  /** 보낸 본문을 기록에 남기지 않는다 (비밀번호처럼 앞 몇 글자도 남기면 안 되는 값) */
  hideSent?: boolean;
}

export type RequestResult = HttpResult & { buffer?: Buffer; fileName?: string };

export interface RequestEnv {
  /** 보낼 수 있는 서버 주소들 (서버 주소, 통합 API 주소) */
  bases: string[];
  session: Session;
  /** 지금 로그인 토큰 */
  jwt?: string;
  record: RecordFn;
}

export async function serverRequest(env: RequestEnv, url: string, o: RequestOptions = {}): Promise<RequestResult> {
  const bases = o.extraBase ? [...env.bases, o.extraBase] : env.bases;
  if (!bases.some((b) => url.startsWith(`${b}/`))) throw new Error(`허용되지 않은 주소: ${url}`);
  const method = o.method ?? (o.form || o.json !== undefined ? 'POST' : 'GET');
  const body = o.json !== undefined ? JSON.stringify(o.json) : o.form ? encodeForm(o.form) : undefined;
  const log = (text: string, resBody?: unknown) => env.record('http', text, resBody, o.secrets);
  let res;
  try {
    const req = net.request({ url, method, session: env.session, useSessionCookies: true });
    req.setHeader('Content-Type', o.json !== undefined ? 'application/json; charset=UTF-8' : 'application/x-www-form-urlencoded; charset=UTF-8');
    req.setHeader('Accept', o.binary ? '*/*' : 'application/json, text/plain, */*');
    if (env.jwt && !o.noAuth) req.setHeader('Authorization', `Bearer ${env.jwt}`);
    for (const [k, v] of Object.entries(o.headers ?? {})) req.setHeader(k, v);
    res = await sendRequest(req, TIMEOUT_MS, body);
  } catch (err) {
    log(`${method} ${url} → ${err instanceof NetTimeoutError ? '시간 초과' : `오류 ${(err as Error).message}`}`);
    throw err;
  }
  const buf = res.body;
  if (o.binary && res.status === 200) {
    const cd = String(res.headers['content-disposition'] ?? '');
    const fileName = /filename\*=UTF-8''([^;]+)/i.exec(cd)?.[1] ?? /filename="?([^";]+)"?/i.exec(cd)?.[1];
    log(`${method} ${url} → ${res.status} (파일 ${buf.length}바이트)`);
    return { status: res.status, body: null, buffer: buf, fileName: fileName ? decodeURIComponent(fileName) : undefined };
  }
  const text = buf.toString('utf-8');
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* HTML 등은 문자열 그대로 */
  }
  const sent = body ? ` (보냄: ${o.hideSent ? '가림' : body.slice(0, 2000)})` : '';
  log(`${method} ${url} → ${res.status}${sent}`, parsed);
  return { status: res.status, body: parsed };
}

/** qs.stringify(기존 앱이 쓰던 방식)와 같은 폼 인코딩: 배열·객체는 a[0]=x, a[b]=y */
export function encodeForm(obj: Record<string, unknown>): string {
  const out: string[] = [];
  const walk = (key: string, v: unknown) => {
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) return v.forEach((x, i) => walk(`${key}[${i}]`, x));
    if (typeof v === 'object') return Object.entries(v as Record<string, unknown>).forEach(([k, x]) => walk(`${key}[${k}]`, x));
    out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  };
  Object.entries(obj).forEach(([k, v]) => walk(k, v));
  return out.join('&');
}
