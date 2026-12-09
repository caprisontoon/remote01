// screenBounds.ts 시험: 저장해 둔 창 위치가 지금 화면 안에 보이는지.
import { describe, expect, it } from 'vitest';
import { isMostlyVisible } from './screenBounds';

const primary = { x: 0, y: 0, width: 1920, height: 1040 };
const right = { x: 1920, y: 0, width: 1920, height: 1040 };

describe('isMostlyVisible', () => {
  it('accepts a window inside the screen', () => {
    expect(isMostlyVisible({ x: 100, y: 100, width: 1280, height: 800 }, [primary])).toBe(true);
  });
  it('rejects a window left on an unplugged monitor', () => {
    expect(isMostlyVisible({ x: 2100, y: 100, width: 1280, height: 800 }, [primary])).toBe(false);
  });
  it('counts a window spanning two monitors', () => {
    expect(isMostlyVisible({ x: 1500, y: 100, width: 1000, height: 600 }, [primary, right])).toBe(true);
  });
  it('rejects a window mostly off-screen', () => {
    expect(isMostlyVisible({ x: 1700, y: 100, width: 1000, height: 600 }, [primary])).toBe(false);
  });
  it('rejects an empty rect', () => {
    expect(isMostlyVisible({ x: 0, y: 0, width: 0, height: 0 }, [primary])).toBe(false);
  });
});
