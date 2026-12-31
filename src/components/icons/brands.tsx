// SNS 로그인 버튼의 서비스 표시. 각 회사 로고라서 모양과 색을 바꾸지 않는다 (리모컨 아이콘 규칙 shape.tsx를 따르지 않는다).
// 치지직: 공식 로고 안내(chzzk.gitbook.io/chzzk/resources/brand-guides)의 아이콘. 상업적 사용은 치지직과 협의가 필요하다.
// 유튜브·트위치 모양: simple-icons 16.42.0 (CC0). 카카오: 카카오 로그인 가이드의 노란 바탕 + 검은 말풍선.
import type { ReactElement } from 'react';

const SIZE = 18;

/** 색 바탕 네모 안에 표시를 넣는다 */
const tile = (background: string, mark: ReactElement) => (
  <svg width={SIZE} height={SIZE} viewBox="0 0 24 24" aria-hidden className="shrink-0">
    <rect width="24" height="24" rx="6" fill={background} />
    {mark}
  </svg>
);

const YOUTUBE = 'M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z';
const TWITCH = 'M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z';
const CHZZK = 'M9.95 4.68L15.12 4.68L13.85 6.63L18.54 6.63L12.49 15.02L18.01 15.02L18.01 18.83L4.78 18.83L10.93 10.34L6.05 10.34z';

export type SnsName = '유튜브' | '치지직' | '트위치' | '카카오';

export const SNS_MARK: Record<SnsName, ReactElement> = {
  유튜브: (
    <svg width={SIZE} height={SIZE} viewBox="0 0 24 24" aria-hidden className="shrink-0">
      <path d="M9 7.5h7.5v9H9z" fill="#fff" />
      <path d={YOUTUBE} fill="#FF0033" />
    </svg>
  ),
  치지직: tile('#000', <path d={CHZZK} fill="#00FFA3" />),
  트위치: tile('#9146FF', <path d={TWITCH} fill="#fff" transform="translate(5 4.8) scale(.6)" />),
  카카오: tile('#FEE500', <path d="M12 5.2c-4.4 0-7.9 2.8-7.9 6.2 0 2.2 1.5 4.2 3.7 5.3l-.8 2.9c-.1.3.2.5.5.3l3.4-2.3c.4 0 .7.1 1.1.1 4.4 0 7.9-2.8 7.9-6.3S16.4 5.2 12 5.2z" fill="#000" />),
};
