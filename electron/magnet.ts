// 자석 기능 (기획서 p27, 팟플레이어 참고): 창끼리 가까워지면 모서리가 붙는다.
// main.ts가 위젯 독립창을 끌 때(snap)와 메인 창을 옮길 때(attachedGroup, 붙은 창 함께 이동) 쓴다. 계산만 해서 magnet.test.ts로 시험한다.
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const SNAP = 14;

const overlaps = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;

/** rect를 others의 가장자리에 붙인다. 붙을 곳이 없으면 그대로 돌려준다. */
export function snap(rect: Box, others: Box[], threshold = SNAP): Box {
  let { x, y } = rect;
  let bestX = threshold + 1;
  let bestY = threshold + 1;
  for (const o of others) {
    const vertical = overlaps(rect.y, rect.y + rect.height, o.y - threshold, o.y + o.height + threshold);
    const horizontal = overlaps(rect.x, rect.x + rect.width, o.x - threshold, o.x + o.width + threshold);
    if (vertical) {
      const candidates = [
        [o.x + o.width, Math.abs(rect.x - (o.x + o.width))], // 내 왼쪽 ↔ 상대 오른쪽
        [o.x - rect.width, Math.abs(rect.x + rect.width - o.x)], // 내 오른쪽 ↔ 상대 왼쪽
      ] as const;
      for (const [nx, d] of candidates) if (d < bestX) { bestX = d; x = nx; }
    }
    if (horizontal) {
      const candidates = [
        [o.y + o.height, Math.abs(rect.y - (o.y + o.height))],
        [o.y - rect.height, Math.abs(rect.y + rect.height - o.y)],
      ] as const;
      for (const [ny, d] of candidates) if (d < bestY) { bestY = d; y = ny; }
    }
  }
  // 붙은 축의 반대쪽 모서리도 가까우면 정렬 (위·아래 끝 맞춤)
  for (const o of others) {
    if (bestX <= threshold && Math.abs(y - o.y) < threshold && bestY > threshold) { y = o.y; bestY = 0; }
    if (bestY <= threshold && Math.abs(x - o.x) < threshold && bestX > threshold) { x = o.x; bestX = 0; }
  }
  return { ...rect, x, y };
}

/**
 * 맞닿았다고 보는 오차(px). Windows 배율(125%·150%)과 듀얼 모니터의 배율 차이 때문에
 * 붙여 둔 창 사이가 1~2px 벌어지기도 해서 3px까지 붙은 것으로 본다.
 */
export const TOUCH = 3;

/** 두 창이 맞닿아 있는지 (TOUCH 오차 허용) */
export function touching(a: Box, b: Box, tol = TOUCH): boolean {
  const v = overlaps(a.y, a.y + a.height, b.y, b.y + b.height);
  const h = overlaps(a.x, a.x + a.width, b.x, b.x + b.width);
  return (
    (v && (Math.abs(a.x + a.width - b.x) <= tol || Math.abs(b.x + b.width - a.x) <= tol)) ||
    (h && (Math.abs(a.y + a.height - b.y) <= tol || Math.abs(b.y + b.height - a.y) <= tol))
  );
}

/** anchor에 직접 또는 다른 창을 거쳐 붙어 있는 창들 (메인 창을 옮기면 같이 움직일 무리). */
export function attachedGroup<K>(anchor: Box, windows: Map<K, Box>): K[] {
  const group: K[] = [];
  const frontier: Box[] = [anchor];
  const left = new Map(windows);
  while (frontier.length) {
    const cur = frontier.pop()!;
    for (const [k, b] of left) {
      if (touching(cur, b)) {
        group.push(k);
        frontier.push(b);
        left.delete(k);
      }
    }
  }
  return group;
}

/**
 * 붙은 창이 메인 창의 어느 모서리를 기준으로 놓여 있는지 (축마다 하나).
 * - after: 메인 창 오른쪽(아래쪽) 바깥. 메인의 오른쪽(아래쪽) 끝 + d 에 내 왼쪽(위쪽)을 둔다
 * - before: 메인 창 왼쪽(위쪽) 바깥. 메인의 왼쪽(위쪽) 끝 + d 에 내 오른쪽(아래쪽)을 둔다
 * - start: 그 밖(메인 위·아래에 붙은 창의 가로 위치 등). 메인의 왼쪽(위쪽) 끝 + d 에 내 왼쪽(위쪽)을 둔다
 */
export interface Anchor {
  x: { edge: 'after' | 'before' | 'start'; d: number };
  y: { edge: 'after' | 'before' | 'start'; d: number };
}

function anchorAxis(m0: number, mSize: number, w0: number, wSize: number): Anchor['x'] {
  if (w0 >= m0 + mSize - TOUCH) return { edge: 'after', d: w0 - (m0 + mSize) };
  if (w0 + wSize <= m0 + TOUCH) return { edge: 'before', d: w0 + wSize - m0 };
  return { edge: 'start', d: w0 - m0 };
}

/** 메인 창(m)에 붙은 창(w)의 기준 모서리를 기억한다. 메인 창을 옮기기 시작할 때 한 번 부른다 */
export function anchorTo(m: Box, w: Box): Anchor {
  return { x: anchorAxis(m.x, m.width, w.x, w.width), y: anchorAxis(m.y, m.height, w.y, w.height) };
}

function placeAxis(a: Anchor['x'], m0: number, mSize: number, wSize: number): number {
  if (a.edge === 'after') return m0 + mSize + a.d;
  if (a.edge === 'before') return m0 + a.d - wSize;
  return m0 + a.d;
}

/**
 * 옮겨진 메인 창(m)에 맞춰 붙은 창의 새 위치를 구한다.
 * 메인 창이 배율이 다른 모니터로 넘어가며 크기가 조금 바뀌어도, 기억한 모서리를 따라가므로 떨어지지 않는다.
 */
export function placeAt(m: Box, a: Anchor, size: { width: number; height: number }): Box {
  return { x: placeAxis(a.x, m.x, m.width, size.width), y: placeAxis(a.y, m.y, m.height, size.height), width: size.width, height: size.height };
}
