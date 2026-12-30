import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPENING_MS, keepOpeningBounds, sameBounds } from './openingBounds';
import type { Rect } from './screenBounds';

const WANT: Rect = { x: -1500, y: 80, width: 1200, height: 800 };

/** 가짜 창. scaledBy()로 Windows가 배율 때문에 크기를 바꾸는 상황을 흉내 낸다 */
class FakeWindow extends EventEmitter {
  constructor(public bounds: Rect) { super(); }
  getBounds() { return this.bounds; }
  setBounds(b: Rect) { this.bounds = b; this.emit('resize'); }
  scaledBy(scale: number) { this.setBounds({ ...this.bounds, width: this.bounds.width * scale, height: this.bounds.height * scale }); }
  isDestroyed() { return false; }
  isMaximized() { return false; }
  isMinimized() { return false; }
}

describe('메인 창을 지난 위치·크기로 열기', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('만들자마자 다른 크기로 열리면 바로잡는다', () => {
    const win = new FakeWindow({ ...WANT, width: 800, height: 533 });
    const onCorrect = vi.fn();
    keepOpeningBounds(win, WANT, onCorrect);
    expect(win.bounds).toEqual(WANT);
    expect(onCorrect).toHaveBeenCalledOnce();
  });

  it('보여 주는 순간 배율 때문에 줄어도 되돌리고, 그동안은 여는 중이다', () => {
    const win = new FakeWindow(WANT);
    const isOpening = keepOpeningBounds(win, WANT, () => {});
    win.emit('show');
    win.scaledBy(1 / 1.5);
    expect(isOpening()).toBe(true);
    vi.advanceTimersByTime(OPENING_MS + 1);
    expect(win.bounds).toEqual(WANT);
    expect(isOpening()).toBe(false);
  });

  it('다 열린 뒤나 사용자가 끌기 시작한 뒤에는 손대지 않는다', () => {
    const win = new FakeWindow(WANT);
    const isOpening = keepOpeningBounds(win, WANT, () => {});
    win.emit('show');
    win.emit('will-resize');
    win.scaledBy(0.8);
    vi.advanceTimersByTime(OPENING_MS + 1);
    expect(win.bounds.width).toBe(960);
    expect(isOpening()).toBe(false);
  });

  it('계속 다시 바뀌어도 끝없이 되돌리지 않는다', () => {
    const win = new FakeWindow(WANT);
    const set = win.setBounds.bind(win);
    win.setBounds = (b) => set({ ...b, width: 700 });
    keepOpeningBounds(win, WANT, () => {});
    win.emit('show');
    win.scaledBy(0.5);
    vi.advanceTimersByTime(OPENING_MS + 1);
    expect(win.bounds.width).toBe(700);
  });

  it('반올림 오차(2px)는 같은 크기로 본다', () => {
    expect(sameBounds(WANT, { ...WANT, width: 1202, x: -1501 })).toBe(true);
    expect(sameBounds(WANT, { ...WANT, width: 1203 })).toBe(false);
  });
});
