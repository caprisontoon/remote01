// 메인 프로세스의 네트워크 공통 처리.
//  - sendRequest: net.request 응답을 끝까지 모아 정확히 한 번만 끝낸다 (성공·실패·시간 초과·중간 끊김)
//  - dropSocket: 웹소켓을 조용히 버린다 (연결 중인 소켓을 끊어도 처리 안 된 오류가 나지 않게)
// 서버 요청(server/http.ts)·실시간(server/realtime.ts)·채팅(chat.ts)·알림창 후원(toonation.ts)이 함께 쓴다.
import type WebSocket from 'ws';

/** net.request의 ClientRequest 중 여기서 쓰는 부분 (테스트에서 가짜 객체로 바꿀 수 있게) */
export interface RequestLike {
  on(event: string, listener: (...args: never[]) => void): unknown;
  abort(): void;
  end(body?: string): void;
}

export interface NetResponse {
  status: number;
  headers: Record<string, string | string[]>;
  body: Buffer;
}

export class NetTimeoutError extends Error {
  constructor(ms: number) {
    super(`서버 응답이 없습니다 (${Math.round(ms / 1000)}초).`);
  }
}

interface ResponseLike {
  statusCode: number;
  headers: Record<string, string | string[]>;
  on(event: string, listener: (...args: never[]) => void): unknown;
}

/**
 * 요청을 보내고 응답 본문까지 받는다. 어떤 경우에도 한 번만 끝나고, 끝나면 시간 제한 타이머를 지운다.
 * 응답을 받는 중 연결이 끊기면 응답 객체에 'error'가 오는데, 듣지 않으면 메인 프로세스 오류 창이 뜬다.
 * 요청의 'close'는 (Electron 38 확인) 보내기가 끝나자마자 응답보다 먼저 오므로 쓰지 않고, 응답의 'close'를 마지막 안전망으로 쓴다.
 */
export function sendRequest(req: RequestLike, timeoutMs: number, body?: string): Promise<NetResponse> {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fn();
    };
    const fail = (e: Error) => finish(() => reject(e));
    const timer = setTimeout(() => {
      fail(new NetTimeoutError(timeoutMs));
      req.abort();
    }, timeoutMs);
    req.on('response', (res: ResponseLike) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(Buffer.from(c)));
      res.on('end', () => finish(() => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) })));
      res.on('error', (e: Error) => fail(e));
      res.on('aborted', () => fail(new Error('응답을 받는 중 요청이 취소되었습니다.')));
      // 정상이면 'end'가 먼저 와서 여기서는 아무 일도 하지 않는다
      res.on('close', () => fail(new Error('응답을 다 받기 전에 연결이 닫혔습니다.')));
    });
    req.on('error', (e: Error) => fail(e));
    req.on('abort', () => fail(new Error('요청이 취소되었습니다.')));
    try {
      req.end(body);
    } catch (e) {
      fail(e as Error);
    }
  });
}

/**
 * 웹소켓을 버린다. 연결 중(CONNECTING)인 소켓을 terminate하면 ws가 다음 틱에 'error'를 내므로,
 * 리스너를 모두 지운 뒤 빈 오류 리스너를 남겨 둔다 (없으면 처리 안 된 예외로 메인 프로세스 오류 창이 뜬다).
 */
export function dropSocket(ws: WebSocket) {
  ws.removeAllListeners();
  ws.on('error', () => undefined);
  ws.terminate();
}
