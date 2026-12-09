// 서버 기능 모듈 단위 테스트: ServerBackend 전체 없이 기능 모듈 하나를 가짜 서버·스토어로 시험한다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../state/store';
import { initialData } from '../mock';
import type { Donation } from '../../types';
import type { AlertboxPlayingInfo, HttpResult } from '../toonaServer';
import { ServerContext, type Server } from './context';
import { Controls } from './controls';
import { AlertboxSync } from './playing';

function setup() {
  vi.useFakeTimers();
  const store = createStore(initialData());
  const ok: HttpResult = { status: 200, body: {} };
  const srv = {
    command: vi.fn(async () => ok),
    call: vi.fn(async () => ok),
    note: vi.fn(async () => undefined),
    alertboxStop: vi.fn(async () => undefined),
  } as unknown as Server;
  const toast = vi.fn();
  const ctx = new ServerContext(srv, store, {
    toast,
    addToList: (items) => store.set((s) => ({ donations: [...items, ...s.donations] })),
  });
  return { store, srv, ctx, toast };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('Controls: 다른 기기에서 바뀐 설정과 메아리', () => {
  it('방금 이 기기에서 바꾼 볼륨의 메아리는 무시하고, 잠시 뒤 다른 기기 변경은 받는다', () => {
    const { store, ctx } = setup();
    const controls = new Controls(ctx);
    controls.setVolume('tts', 30);
    // 서버가 같은 변경을 되돌려 보냄 (210 = tts 볼륨)
    controls.onRemote({ remote: 1, code: 210, value: 90 });
    expect(store.get().volume.tts).toBe(30);
    vi.advanceTimersByTime(2000);
    controls.onRemote({ remote: 1, code: 210, value: 90 });
    expect(store.get().volume.tts).toBe(90);
    controls.onLeave();
  });

  it('볼륨은 멈춘 뒤 한 번만 보낸다', () => {
    const { srv, ctx } = setup();
    const controls = new Controls(ctx);
    controls.setVolume('tts', 10);
    controls.setVolume('tts', 20);
    controls.setVolume('tts', 30);
    vi.advanceTimersByTime(500);
    expect(srv.command).toHaveBeenCalledTimes(1);
    expect(srv.command).toHaveBeenCalledWith({ name: 'volume', type: 'tts_volume', value: 30 });
  });

  it('서버 반영에 실패하면 화면을 되돌리고 알린다', async () => {
    const { store, srv, ctx, toast } = setup();
    vi.mocked(srv.command).mockResolvedValueOnce({ status: 500, body: null });
    const controls = new Controls(ctx);
    const before = store.get().usageMaster;
    controls.setUsageMaster(!before);
    expect(store.get().usageMaster).toBe(!before);
    await vi.waitFor(() => expect(store.get().usageMaster).toBe(before));
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('서버에 반영하지 못했습니다'), 'error', 4000);
  });
});

describe('AlertboxSync: 재생 중인 후원 표시', () => {
  const donation = (id: string, nickname: string, cash: number): Donation => ({ id, kind: 'text', donorId: `acc:${nickname}`, nickname, account: '', cash, createdAt: 0, server: { time: '', replay: 1, code: 100, acc: nickname, rawName: nickname } });
  const playing = (name: string, amount: number): AlertboxPlayingInfo => ({ time: '', donateTime: '', replayData: '', code: 101, codeEx: 100, name, amount, codeName: '' });

  it('시각이 없는 알림은 받은 순서로 맞추고, 끝나면 강조를 지운다', () => {
    const { store, ctx } = setup();
    const sync = new AlertboxSync(ctx);
    store.set({ alertbox: { state: 'ready' }, donations: [donation('d2', 'b', 2000), donation('d1', 'a', 1000)] });
    sync.onLiveDonation('d1');
    sync.onLiveDonation('d2');
    sync.onPlaying(playing('b', 2000));
    expect(store.get().playingIds).toEqual(['d2']);
    // 목업처럼 타이머로 지우지 않는다: 알림창이 끝났다고 알려 줄 때까지 유지
    vi.advanceTimersByTime(60_000);
    expect(store.get().playingIds).toEqual(['d2']);
    sync.onPlaying(null);
    expect(store.get().playingIds).toEqual([]);
  });

  it('알림창이 꺼져 있으면 줄 세우지 않는다', () => {
    const { store, ctx } = setup();
    const sync = new AlertboxSync(ctx);
    store.set({ alertbox: { state: 'off' }, donations: [donation('d1', 'a', 1000)] });
    sync.onLiveDonation('d1');
    sync.onPlaying(playing('a', 1000));
    expect(store.get().playingIds).toEqual([]);
  });

  it('로그아웃하면 알림창을 닫고 줄을 비운다', () => {
    const { store, srv, ctx } = setup();
    const sync = new AlertboxSync(ctx);
    store.set({ alertbox: { state: 'ready' }, donations: [donation('d1', 'a', 1000)] });
    sync.onLiveDonation('d1');
    sync.onLeave();
    expect(srv.alertboxStop).toHaveBeenCalled();
    sync.onPlaying(playing('a', 1000));
    expect(store.get().playingIds).toEqual([]);
  });
});
