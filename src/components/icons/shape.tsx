// 리모컨 아이콘을 그리는 틀. 앱 아이콘(build/icon-mark.svg)과 같은 규칙으로 그린다:
// 굵고 둥근 면, 진한 앞 조각 + 연한 뒤 조각 두 톤, 앞 조각이 지나가는 자리만큼 뒤 조각이 파인다.
// 아이콘 모양 데이터는 glyphs.ts, 색은 글자색(currentColor)을 따른다.
import { useId, type ReactElement } from 'react';

/** 한 조각: 채운 면(round = 모서리 둥글기) 또는 굵은 선(line = 선 굵기). 24×24 좌표 */
export interface Shape {
  d: string;
  line?: number;
  round?: number;
}

export interface Glyph {
  /** 진한 앞 조각 */
  front: Shape[];
  /** 연한 뒤 조각 (앞 조각 둘레만큼 파인다) */
  back?: Shape[];
  /** 앞 조각에 뚫는 구멍 */
  holes?: Shape[];
  /** 뒤 조각에 뚫는 구멍 */
  backHoles?: Shape[];
}

export interface IconProps {
  size?: number;
  className?: string;
}
export type RemoteIcon = (props: IconProps) => ReactElement;

/** 앞 조각과 뒤 조각 사이 틈 (24 기준) */
const GAP = 1.5;
/** 뒤 조각의 진하기. 파란 바탕 위 흰색이면 앱 아이콘의 연한 파랑(#A8CCFF)이 된다 */
const BACK_OPACITY = 0.48;

/** 원 */
export const circle = (cx: number, cy: number, r: number): Shape => ({ d: `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z` });
/** 모서리가 둥근 네모 */
export const box = (x: number, y: number, w: number, h: number, r: number): Shape => ({
  d: `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`,
});
/** 끝이 둥근 굵은 선 */
export const line = (d: string, width = 2.6): Shape => ({ d, line: width });
/** 채운 면. round를 주면 모서리가 그만큼 둥글어진다 */
export const fill = (d: string, round = 0): Shape => ({ d, round });

/** 조각을 한 가지 색으로 그린다. grow = 둘레로 더 넓힐 폭 (파인 자리를 만들 때) */
function paint(shapes: Shape[], color: string, grow = 0) {
  return shapes.map((s, i) => (
    <path key={i} d={s.d} fill={s.line ? 'none' : color} stroke={color} strokeWidth={(s.line ?? s.round ?? 0) + grow * 2} strokeLinecap="round" strokeLinejoin="round" />
  ));
}

/** 모양 데이터로 아이콘 컴포넌트를 만든다 */
export function createIcon({ front, back, holes, backHoles }: Glyph): RemoteIcon {
  return function Icon({ size = 18, className }) {
    // 같은 아이콘이 화면에 여러 번 나와도 마스크 이름이 겹치지 않게 한다
    const id = useId().replace(/[^\w-]/g, '');
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
        {back && (
          <>
            <mask id={`${id}b`} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
              <rect width="24" height="24" fill="#fff" />
              {paint(front, '#000', GAP)}
              {backHoles && paint(backHoles, '#000')}
            </mask>
            {/* 조각끼리 겹친 곳이 진해지지 않게 투명도는 묶음에 준다 */}
            <g mask={`url(#${id}b)`} opacity={BACK_OPACITY}>{paint(back, 'currentColor')}</g>
          </>
        )}
        {holes && (
          <mask id={`${id}f`} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
            <rect width="24" height="24" fill="#fff" />
            {paint(holes, '#000')}
          </mask>
        )}
        <g mask={holes ? `url(#${id}f)` : undefined}>{paint(front, 'currentColor')}</g>
      </svg>
    );
  };
}
