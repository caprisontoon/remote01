// 메인 창을 지난번 위치·크기 그대로 여는 일 (2.17.11).
//
// Windows에서 배율이 다른 모니터를 함께 쓰면, 창을 만들거나 보여 줄 때 Windows·Electron이 크기를 다른 모니터의 배율로
// 다시 계산해 작거나 크게 열리는 경우가 있다 (electron 이슈 18622·32516). 그 크기가 그대로 저장되면 켤 때마다 점점 어긋난다.
// 그래서 여는 동안에는 저장한 위치·크기로 되돌리고, 그 사이의 변화는 저장하지 않는다.
import type { Rect } from './screenBounds';

/** 창이 보인 뒤 이 시간(ms)까지는 여는 중으로 본다 */
export const OPENING_MS = 600;
/** 서로 되돌리기를 끝없이 반복하지 않게 하는 횟수 */
const MAX_CORRECTIONS = 5;
/** 배율 125%·150%에서 생기는 반올림 오차(px). 이만큼 다른 것은 같은 위치·크기로 본다 */
const ROUNDING_PX = 2;

/** BrowserWindow에서 여기서 쓰는 것만 (시험에서 가짜 창을 넣을 수 있게) */
export interface OpeningWindow {
  getBounds(): Rect;
  setBounds(bounds: Rect): void;
  isDestroyed(): boolean;
  isMaximized(): boolean;
  isMinimized(): boolean;
  on(event: string, listener: () => void): unknown;
  once(event: string, listener: () => void): unknown;
}

/** 반올림 오차 안에서 같은 위치·크기인지 */
export function sameBounds(a: Rect, b: Rect): boolean {
  return (['x', 'y', 'width', 'height'] as const).every((k) => Math.abs(a[k] - b[k]) <= ROUNDING_PX);
}

/**
 * 창이 열리는 동안 want 위치·크기를 지킨다. 돌려주는 함수는 아직 여는 중인지(true면 위치·크기를 저장하지 말 것) 알려 준다.
 * 사용자가 창을 직접 옮기거나 크기를 바꾸기 시작하면(will-move·will-resize는 사용자가 끌 때만 온다) 바로 그만둔다.
 */
export function keepOpeningBounds(win: OpeningWindow, want: Rect, onCorrect: (got: Rect) => void): () => boolean {
  let opening = true;
  let corrections = 0;
  const finish = () => { opening = false; };
  const correct = () => {
    if (!opening || win.isDestroyed() || win.isMaximized() || win.isMinimized()) return;
    const got = win.getBounds();
    if (sameBounds(got, want) || corrections >= MAX_CORRECTIONS) return;
    corrections++;
    onCorrect(got);
    win.setBounds(want);
  };
  // 크기 변화 신호 안에서 바로 되돌리면 Windows가 하던 계산이 뒤에 덮어쓸 수 있어 한 박자 뒤에 되돌린다
  const correctLater = () => setImmediate(correct);
  win.on('resize', correctLater);
  win.on('move', correctLater);
  win.on('will-resize', finish);
  win.on('will-move', finish);
  win.once('show', () => {
    correctLater();
    setTimeout(() => { correct(); finish(); }, OPENING_MS);
  });
  correct();
  return () => opening;
}
