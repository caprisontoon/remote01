// 앱 상태를 담는 아주 작은 스토어 (Redux·Zustand 같은 라이브러리 대신 직접 만든 30줄짜리).
//
// 왜 직접 만들었나:
//   - 상태를 React 바깥에서도 읽고 써야 한다. 목업 백엔드의 후원 시뮬레이터(api/mock.ts),
//     창 사이 동기화(state/app.ts — 메인 창이 분리된 위젯 창에 상태를 보냄), 단축키 처리 등은 컴포넌트가 아니다.
//   - 필요한 기능이 get / set / subscribe 셋뿐이라 라이브러리를 들일 만큼 크지 않다.
//
// 쓰는 법:
//   const s = createStore({ count: 0 });
//   s.set({ count: 1 });                         // 일부만 바꾸기 (얕게 합친다)
//   s.set((prev) => ({ count: prev.count + 1 })); // 이전 값으로 계산
//   const count = useStore(s, (x) => x.count);    // 컴포넌트에서 구독 — 고른 값이 바뀔 때만 다시 그린다
//
// 실제 스토어: state/app.ts(dataStore·settingsStore·layoutStore — 공유·저장), state/ui.ts(uiStore — 창 하나 안의 화면 상태).
// 컴포넌트에서는 보통 lib/hooks.ts의 useData / useSettings로 감싸 쓴다.
import { useCallback, useRef, useSyncExternalStore } from 'react';

/** 아주 작은 외부 스토어. React 바깥(백엔드 시뮬레이터, 창 간 동기화)에서도 읽고 쓸 수 있다. */
export interface Store<T> {
  get(): T;
  set(next: Partial<T> | ((prev: T) => Partial<T>)): void;
  replace(next: T): void;
  subscribe(fn: () => void): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((fn) => fn());
  return {
    get: () => state,
    set(next) {
      // 항상 새 객체를 만든다 — useStore가 참조 비교로 바뀜을 알아차리게
      const patch = typeof next === 'function' ? next(state) : next;
      state = { ...state, ...patch };
      emit();
    },
    /** 통째로 바꾸기 (다른 창에서 받은 전체 상태를 적용할 때) */
    replace(next) {
      state = next;
      emit();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

/** 배열·객체는 한 단계만 비교한다 (항목 참조가 같으면 같은 값). */
export function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * 스토어 구독 훅.
 * 셀렉터가 매번 새 배열·객체를 만들어도(예: list.filter(...)) 내용이 같으면 이전 값을 돌려준다.
 * 그러지 않으면 useSyncExternalStore가 값이 계속 바뀐다고 보고 무한 갱신(React #185)에 빠진다.
 */
export function useStore<T extends object, S>(store: Store<T>, selector: (s: T) => S): S {
  const cache = useRef<{ value: S } | null>(null);
  const getSnapshot = useCallback(() => {
    const next = selector(store.get());
    if (cache.current && shallowEqual(cache.current.value, next)) return cache.current.value;
    cache.current = { value: next };
    return next;
  }, [store, selector]);
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}
