// 저장해 둔 창 위치가 지금 연결된 화면 안에 있는지 확인한다 (모니터를 뺀 뒤 창이 화면 밖에서 열리지 않게).
// 화면 정보(screen)는 메인 프로세스(main.ts onScreen)에서 넘겨받고, 여기서는 계산만 한다 (테스트할 수 있게).
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** 창 넓이의 절반 이상이 화면(작업 영역) 안에 보이면 true. 화면끼리는 겹치지 않으므로 겹친 넓이를 더한다 */
export function isMostlyVisible(rect: Rect, workAreas: Rect[], ratio = 0.5): boolean {
  if (!(rect.width > 0 && rect.height > 0)) return false;
  const seen = workAreas.reduce((sum, a) => sum + overlap(rect, a), 0);
  return seen >= rect.width * rect.height * ratio;
}
