// ServerBackend 통합 테스트: 가짜 서버(fakeServer)로 로그인 흐름·웹소켓·목록 합치기·목업 동작이 새지 않는지 확인한다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../state/store';
import { MockBackend, initialData } from './mock';
import { ServerBackend } from './serverBackend';
import type { DesktopBridge } from '../platform';
import type { HttpResult, ServerCall, ServerEvent, ServerFetch } from './toonaServer';

type Srv = DesktopBridge['server'];

/** 응답을 시험마다 바꿀 수 있는 가짜 서버 */
function fakeServer() {
  let emit: (ev: ServerEvent) => void = () => undefined;
  const ok = (body: unknown = {}): HttpResult => ({ status: 200, body });
  const h = {
    call: (_c: ServerCall): Promise<HttpResult> => Promise.resolve(ok()),
    fetch: (what: ServerFetch): Promise<HttpResult> => Promise.resolve(ok(what === 'alertList' ? { list: [] } : {})),
  };
  const srv = {
    info: async () => ({ host: 'https://dev.toon.at', wsBase: '', apiHost: '', apiDefault: '', hasToken: false, channels: {}, loggedIn: true }),
    refreshChannels: async () => undefined,
    connect: async () => undefined,
    logout: async () => undefined,
    chatStart: async () => undefined,
    chatStop: async () => undefined,
    alertboxStop: async () => undefined,
    alertboxStart: vi.fn(async () => undefined),
    call: (c: ServerCall) => h.call(c),
    fetch: (w: ServerFetch) => h.fetch(w),
    command: async () => ok(),
    onEvent: (cb: (ev: ServerEvent) => void) => {
      emit = cb;
      return () => undefined;
    },
  } as unknown as Srv;
  return { srv, h, emit: (data: unknown) => emit({ type: 'message', data }), emitEvent: (ev: ServerEvent) => emit(ev) };
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const p = new Promise<T>((r) => (resolve = r));
  return { p, resolve };
};
const videoPacket = (time: string) => ({ code: 101, code_ex: 300, intercept: 1, donate_time: time, forward_data: 'FWD', content: { name: '시청자', account: 'acc1', amount: 5000, video_info: { v: 'abc', title: '영상' } } });

async function setup() {
  vi.useFakeTimers();
  const store = createStore(initialData());
  const f = fakeServer();
  const b = new ServerBackend(store, f.srv);
  b.boot();
  await flush();
  return { store, b, ...f };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('ServerBackend: 영상 수락·거절', () => {
  it('응답보다 remote_sync(메아리)가 먼저 와도 리스트에 한 줄만', async () => {
    const { store, b, h, emit } = await setup();
    emit(videoPacket('639000000000000001'));
    expect(store.get().pending.map((p) => p.id)).toEqual(['v:639000000000000001']);
    const forward = deferred<HttpResult>();
    h.call = (c) => (c.path.includes('/alert/forward/') ? forward.p : Promise.resolve({ status: 200, body: {} }));
    b.acceptPending('v:639000000000000001');
    emit({ remote_sync: 1, payload: '639000000000000001' });
    forward.resolve({ status: 200, body: {} });
    await flush();
    expect(store.get().donations.filter((d) => d.id.startsWith('srv-639000000000000001'))).toHaveLength(1);
    expect(store.get().pending).toHaveLength(0);
    b.logout();
  });

  it('첫 요청이 실패하면 카드를 되살린다', async () => {
    const { store, b, h, emit } = await setup();
    emit(videoPacket('639000000000000002'));
    h.call = (c) => Promise.resolve({ status: c.path.includes('/alert/deny/') ? 500 : 200, body: {} });
    b.rejectPending('v:639000000000000002');
    await flush();
    expect(store.get().pending.map((p) => p.id)).toEqual(['v:639000000000000002']);
    expect(store.get().donations.some((d) => d.id.startsWith('srv-639000000000000002'))).toBe(false);
    b.logout();
  });
});

describe('ServerBackend: 목록 응답과 웹소켓', () => {
  it('목록을 받는 동안 웹소켓으로 온 후원은 남긴다', async () => {
    const { store, b, h, emit } = await setup();
    const list = deferred<HttpResult>();
    h.fetch = (w) => (w === 'alertList' ? list.p : Promise.resolve({ status: 200, body: {} }));
    const done = b.serverReload();
    emit({ code: 101, code_ex: 100, donate_time: '639000000000000003', content: { name: 'a', account: 'acc2', amount: 1000 } });
    list.resolve({ status: 200, body: { list: [] } });
    await done;
    expect(store.get().donations.map((d) => d.id)).toContain('srv-639000000000000003-acc2');
    b.logout();
  });

  it('서버 대기 후원은 이 기기에서 마감 처리하지 않는다', async () => {
    const { store, b } = await setup();
    store.set({ pending: [{ id: 'lb:1', kind: 'luckybox', donorId: 'x', nickname: 'x', account: '', cash: 1000, createdAt: 0, deadline: 1 } as never] });
    (b as unknown as { tick(): void }).tick();
    expect(store.get().pending.map((p) => p.id)).toEqual(['lb:1']);
    expect(store.get().donations).toHaveLength(0);
    b.logout();
  });

  it('같은 결과 패킷이 두 번 와도 한 줄', async () => {
    const { store, b, emit } = await setup();
    const pkt = { code: 257, content: { playbox: { playbox_id: 9, name: 'p', amount: 1000 } } };
    emit(pkt);
    emit(pkt);
    expect(store.get().donations.filter((d) => d.id === 'pr:9')).toHaveLength(1);
    b.logout();
  });

  it('로그아웃 뒤 끝난 다시 받기는 알림창·상태를 되살리지 않는다', async () => {
    const { store, b, h, srv } = await setup();
    const list = deferred<HttpResult>();
    h.fetch = (w) => (w === 'alertList' ? list.p : Promise.resolve({ status: 200, body: {} }));
    void b.serverReload();
    b.logout();
    list.resolve({ status: 200, body: { list: [{ time: '639000000000000004', alert_type: 100, name: 'z', acc: 'z' }] } });
    await flush();
    expect(store.get().donations).toHaveLength(0);
    expect(srv.alertboxStart).not.toHaveBeenCalled();
  });
});

describe('ServerBackend: 목업 동작이 새지 않는다', () => {
  it('MockBackend를 물려받지 않는다', async () => {
    const { b } = await setup();
    expect(b).not.toBeInstanceOf(MockBackend);
    b.logout();
  });

  it('재생 중인 후원 강조는 목업 재생 타이머로 지워지지 않고, 알림창이 끝났다고 할 때 지운다', async () => {
    const { store, b, emit, emitEvent } = await setup();
    store.set({ alertbox: { state: 'ready' } });
    emit({ code: 101, code_ex: 100, donate_time: '639000000000000005', content: { name: 'n', account: 'acc5', amount: 3000 } });
    const id = 'srv-639000000000000005-acc5';
    emitEvent({ type: 'alertboxPlaying', playing: { time: '', donateTime: '639000000000000005', replayData: '', code: 101, codeEx: 100, name: 'n', amount: 3000, codeName: '' } });
    expect(store.get().playingIds).toEqual([id]);
    vi.advanceTimersByTime(30_000);
    expect(store.get().playingIds).toEqual([id]);
    emitEvent({ type: 'alertboxPlaying', playing: null });
    expect(store.get().playingIds).toEqual([]);
    b.logout();
  });

  it('로그인 뒤 가상 후원·대기 후원·채팅을 만들지 않는다', async () => {
    const { store, b } = await setup();
    await flush();
    vi.advanceTimersByTime(60_000);
    expect(store.get().donations).toHaveLength(0);
    expect(store.get().pending).toHaveLength(0);
    expect(store.get().chat).toHaveLength(0);
    b.logout();
  });
});
