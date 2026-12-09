// magnet.ts 시험: 창 모서리 붙이기와 붙어 있는 창 묶음 계산.
import { describe, expect, it } from 'vitest';
import { anchorTo, attachedGroup, placeAt, snap, touching } from './magnet';

const main = { x: 100, y: 100, width: 800, height: 600 };

describe('snap', () => {
  it('sticks to the right edge of the main window when close', () => {
    expect(snap({ x: 908, y: 200, width: 300, height: 200 }, [main]).x).toBe(900);
  });
  it('sticks to the left edge', () => {
    expect(snap({ x: -195, y: 200, width: 300, height: 200 }, [main]).x).toBe(-200);
  });
  it('aligns the top when glued to the side', () => {
    expect(snap({ x: 905, y: 108, width: 300, height: 200 }, [main])).toMatchObject({ x: 900, y: 100 });
  });
  it('ignores windows that are far away', () => {
    const r = { x: 1000, y: 200, width: 300, height: 200 };
    expect(snap(r, [main])).toEqual(r);
  });
});

describe('attachedGroup', () => {
  it('collects windows touching the anchor directly or through another window', () => {
    const wins = new Map([
      ['a', { x: 900, y: 100, width: 300, height: 200 }], // 메인 오른쪽에 붙음
      ['b', { x: 900, y: 300, width: 300, height: 200 }], // a 아래에 붙음
      ['c', { x: 1500, y: 100, width: 300, height: 200 }], // 떨어짐
    ]);
    expect(attachedGroup(main, wins).sort()).toEqual(['a', 'b']);
  });
  it('touching needs overlap on the other axis', () => {
    expect(touching(main, { x: 900, y: 800, width: 100, height: 100 })).toBe(false);
  });
});

describe('anchorTo / placeAt (메인 창을 옮길 때 붙은 창 따라가기)', () => {
  it('follows the right edge even when the main window changes size (다른 배율 모니터로 넘어갈 때)', () => {
    const w = { x: 900, y: 150, width: 300, height: 200 };
    const a = anchorTo(main, w);
    const moved = { x: 1700, y: 120, width: 803, height: 602 }; // 배율 반올림으로 크기가 조금 바뀜
    const p = placeAt(moved, a, w);
    expect(p).toEqual({ x: 2503, y: 170, width: 300, height: 200 });
    expect(touching(moved, p)).toBe(true);
  });
  it('keeps a window on the left side glued by its right edge', () => {
    const w = { x: -200, y: 100, width: 300, height: 200 };
    const p = placeAt({ x: 50, y: 0, width: 790, height: 600 }, anchorTo(main, w), w);
    expect(p).toMatchObject({ x: -250, y: 0 });
  });
  it('keeps a window below the main window glued to the bottom edge', () => {
    const w = { x: 300, y: 700, width: 300, height: 200 };
    const p = placeAt({ x: 0, y: 0, width: 800, height: 605 }, anchorTo(main, w), w);
    expect(p).toMatchObject({ x: 200, y: 605 });
  });
  it('treats a 2px gap as touching (Windows 배율 오차)', () => {
    expect(touching(main, { x: 902, y: 200, width: 100, height: 100 })).toBe(true);
    expect(touching(main, { x: 905, y: 200, width: 100, height: 100 })).toBe(false);
  });
});
