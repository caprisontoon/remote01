// 화면 곳곳에서 쓰는 작은 React 훅 모음.
// - useData / useSettings: 공유 상태(state/app.ts의 dataStore·settingsStore)에서 필요한 값만 골라 구독한다.
//   고른 값이 바뀔 때만 다시 그려지므로, 위젯은 쓰는 값만 골라 받는 것이 좋다 (state/store.ts의 useStore 참고).
// - 크기·시각처럼 브라우저에서 계속 바뀌는 값을 따라가는 훅.
import { useEffect, useRef, useState } from 'react';
import { dataStore, settingsStore } from '../state/app';
import type { RemoteData } from '../state/data';
import { useStore } from '../state/store';
import type { Settings } from '../types';

export const useData = <S,>(selector: (d: RemoteData) => S) => useStore(dataStore, selector);
export const useSettings = <S,>(selector: (s: Settings) => S) => useStore(settingsStore, selector);

/** 창 너비가 이 값 이하면 모바일 화면(MobileApp)을 쓴다 (p88~). 웹 창 분리도 이 너비를 넘을 때만 된다 */
export const MOBILE_MAX_WIDTH = 768;

/** 1초마다 갱신되는 현재 시각 (남은 시간, 상대 시간 표기용). */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/**
 * 위젯 컨테이너 폭. 폭에 따라 표 ↔ 카드(반응형 UI)로 바꾼다.
 * useSize와 비슷하지만 너비만 본다 — 높이가 바뀔 때(캔버스에서 위젯을 위아래로 늘릴 때)는 다시 그리지 않는다.
 */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** 요소의 내부 크기(너비·높이)를 따라간다. 위젯이 자기 칸 크기에 맞춰 배치를 고를 때 쓴다. */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** 바깥 클릭 시 닫기 (모달·드롭다운 공통 정책). */
export function useOutsideClick<T extends HTMLElement>(onOutside: () => void, active = true) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!active) return;
    const h = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOutside();
    };
    // capture 단계에서 받는다 — 안쪽 요소가 stopPropagation해도 바깥 클릭 판정은 빠지지 않게
    document.addEventListener('pointerdown', h, true);
    return () => document.removeEventListener('pointerdown', h, true);
  }, [onOutside, active]);
  return ref;
}
