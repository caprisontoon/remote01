// 이 PC(브라우저)에 저장하는 값: localStorage 키 이름과 안전한 읽기·쓰기.
// 백엔드(목업·서버)와 state/app.ts가 함께 쓴다. 키 이름을 한곳에 모아 두어 "어디에 무엇을 저장하는지" 바로 찾을 수 있게 했다.
// 저장소를 못 쓰는 환경(사생활 보호 모드 등)에서도 앱이 멈추지 않도록 모든 접근을 try/catch로 감싼다.
import type { Settings } from '../types';

/** 리모컨 설정 전체 (state/app.ts가 바뀔 때마다 저장한다) */
export const SETTINGS_KEY = 'toona.settings';
/** 목업 로그인의 '로그인 상태 유지' */
export const KEEP_LOGIN_KEY = 'toona.keepLogin';
/** 광고 팝업 '오늘 하루 보지 않기' (그날 자정 시각, ms) */
export const AD_HIDDEN_KEY = 'toona.adHiddenUntil';
/** 투네애드 약관 '오늘 하루 열지 않음' (기존 앱 localStorage hidePopupDate) */
export const AD_TERMS_HIDDEN_KEY = 'toona.adTermsHiddenUntil';
/** 서버 모드에서 읽은 공지 id 목록 (다시 켜도 읽음 표시 유지) */
export const READ_NOTICES_KEY = 'toona.readNotices';

export function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 저장소를 못 쓰는 환경 */
  }
}

export function safeRemove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* noop */
  }
}

/**
 * 저장된 리모컨 설정. 백엔드는 설정 스토어를 직접 받지 않아 저장된 값을 읽는다.
 * 저장된 값이 없거나 깨졌으면 빈 객체 (각 사용처가 기본값을 정한다).
 */
export function readSettings(): Partial<Settings> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
    return v && typeof v === 'object' ? (v as Partial<Settings>) : {};
  } catch {
    return {};
  }
}

/** 오늘 밤 자정(다음 날 0시) 시각. '오늘 하루 보지 않기' 값으로 쓴다 */
export const nextMidnight = () => {
  const d = new Date();
  d.setHours(24, 0, 0, 0);
  return d.getTime();
};
