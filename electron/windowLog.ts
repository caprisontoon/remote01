// 창 기록: 메인 창·위젯 독립창의 위치·크기 변화와 모니터 정보를 최근 300개까지 메모리에 둔다.
// 듀얼 모니터·Windows 배율에서만 생기는 문제(자석이 떨어짐, 창 크기가 바뀜 등)는 자동 시험으로 재현이 어려워,
// 사용자가 [연동 기록 저장]으로 만든 파일의 "windows" 항목을 보고 원인을 찾는다 (2.17.5).
// 마우스로 끄는 동안의 움직임은 너무 많아 하나하나 남기지 않고, 시작·끝과 크기가 어긋난 순간만 남긴다.
import { screen, type Rectangle } from 'electron';

export interface WindowLogEntry {
  at: string;
  /** 무슨 일인지 (예: '위젯 끌기 끝', '크기 되돌림') */
  event: string;
  /** 창 이름: 'main' 또는 위젯 id */
  win?: string;
  data?: unknown;
}

const MAX = 300;
const entries: WindowLogEntry[] = [];

/** 창 기록 남기기 */
export function logWindow(event: string, win?: string, data?: unknown) {
  entries.unshift({ at: new Date().toISOString(), event, win, data });
  if (entries.length > MAX) entries.length = MAX;
}

/** 창이 놓인 모니터의 배율 (예: 1.5 = 150%) */
export function scaleAt(b: Rectangle): number {
  try {
    return screen.getDisplayMatching(b).scaleFactor;
  } catch {
    return 0;
  }
}

/** 연결된 모니터 목록 (위치·크기·작업 영역·배율) */
function displays() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d) => ({
    id: d.id,
    primary: d.id === primary,
    bounds: d.bounds,
    workArea: d.workArea,
    scale: d.scaleFactor,
  }));
}

/** 모니터를 꽂거나 빼거나 배율을 바꾸면 기록한다. app ready 뒤에 한 번 부른다 */
export function watchDisplays() {
  logWindow('모니터 정보', undefined, displays());
  screen.on('display-added', () => logWindow('모니터 연결됨', undefined, displays()));
  screen.on('display-removed', () => logWindow('모니터 빠짐', undefined, displays()));
  screen.on('display-metrics-changed', (_e, d, changed) => logWindow('모니터 설정 바뀜', undefined, { id: d.id, changed, scale: d.scaleFactor, bounds: d.bounds }));
}

/** 기록 파일에 넣을 내용. nowWindows: 저장하는 순간의 창 위치들 */
export function windowLogSnapshot(nowWindows: Record<string, unknown>) {
  return { displays: displays(), now: nowWindows, entries };
}
