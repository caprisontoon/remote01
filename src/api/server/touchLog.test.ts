// TouchLog 단위 테스트: 늦게 온 HTTP 목록이 그 사이 바뀐 항목을 덮어쓰지 않게 하는 순번 기록
import { describe, expect, it } from 'vitest';
import { TouchLog } from './touchLog';

describe('TouchLog', () => {
  it('요청 직전 순번 뒤에 바뀐 것만 touchedAfter', () => {
    const log = new TouchLog();
    log.touch('a');
    const since = log.now;
    log.touch('b');
    expect(log.touchedAfter('a', since)).toBe(false);
    expect(log.touchedAfter('b', since)).toBe(true);
    expect(log.touchedAfter('모름', since)).toBe(false);
  });

  it('다시 바뀌면 새 순번으로', () => {
    const log = new TouchLog();
    log.touch('a');
    const since = log.now;
    log.touch('a');
    expect(log.touchedAfter('a', since)).toBe(true);
  });

  it('최대 개수를 넘으면 가장 오래된 것부터 버린다', () => {
    const log = new TouchLog(2);
    log.touch('a');
    log.touch('b');
    log.touch('c');
    expect(log.touchedAfter('a', 0)).toBe(false);
    expect(log.touchedAfter('b', 0)).toBe(true);
    expect(log.touchedAfter('c', 0)).toBe(true);
  });

  it('clear는 기록만 비우고 순번은 이어 간다', () => {
    const log = new TouchLog();
    log.touch('a');
    const before = log.now;
    log.clear();
    expect(log.touchedAfter('a', 0)).toBe(false);
    log.touch('b');
    expect(log.now).toBeGreaterThan(before);
  });
});
