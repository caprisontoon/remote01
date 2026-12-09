// netUtil.ts 시험: 요청이 어떤 끝(성공·오류·시간 초과·중간 끊김)이든 정확히 한 번 끝나는지.
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NetTimeoutError, sendRequest } from './netUtil';

class FakeReq extends EventEmitter {
  aborted = 0;
  sent: string | undefined;
  abort() {
    this.aborted++;
    this.emit('abort');
  }
  end(body?: string) {
    this.sent = body;
  }
}
const fakeRes = (status = 200) => Object.assign(new EventEmitter(), { statusCode: status, headers: { 'content-type': 'text/plain' } });

afterEach(() => vi.useRealTimers());

describe('sendRequest', () => {
  it('collects the body and resolves once', async () => {
    const req = new FakeReq();
    const p = sendRequest(req, 1000, 'a=1');
    const res = fakeRes();
    req.emit('response', res);
    res.emit('data', Buffer.from('hel'));
    res.emit('data', Buffer.from('lo'));
    res.emit('end');
    res.emit('close');
    const r = await p;
    expect(req.sent).toBe('a=1');
    expect(r.status).toBe(200);
    expect(r.body.toString()).toBe('hello');
  });

  it('rejects (instead of throwing) when the connection drops mid-body', async () => {
    const req = new FakeReq();
    const p = sendRequest(req, 1000);
    const res = fakeRes();
    req.emit('response', res);
    res.emit('data', Buffer.from('par'));
    // 리스너가 없으면 EventEmitter가 던진다 → 여기서 던지지 않아야 한다
    expect(() => res.emit('error', new Error('net::ERR_CONTENT_LENGTH_MISMATCH'))).not.toThrow();
    req.emit('error', new Error('net::ERR_CONTENT_LENGTH_MISMATCH'));
    await expect(p).rejects.toThrow('ERR_CONTENT_LENGTH_MISMATCH');
  });

  it('rejects when the response closes without end', async () => {
    const req = new FakeReq();
    const p = sendRequest(req, 1000);
    const res = fakeRes();
    req.emit('response', res);
    res.emit('close');
    await expect(p).rejects.toThrow();
  });

  it('times out, aborts the request and rejects with NetTimeoutError', async () => {
    vi.useFakeTimers();
    const req = new FakeReq();
    const p = sendRequest(req, 15_000);
    const check = expect(p).rejects.toBeInstanceOf(NetTimeoutError);
    vi.advanceTimersByTime(15_000);
    await check;
    expect(req.aborted).toBe(1);
  });

  it('rejects on abort without a response', async () => {
    const req = new FakeReq();
    const p = sendRequest(req, 1000);
    req.abort();
    await expect(p).rejects.toThrow('취소');
  });

  it('does not use request close (it fires before the response in Electron)', async () => {
    const req = new FakeReq();
    const p = sendRequest(req, 1000);
    req.emit('close');
    const res = fakeRes(201);
    req.emit('response', res);
    res.emit('end');
    await expect(p).resolves.toMatchObject({ status: 201 });
  });
});
