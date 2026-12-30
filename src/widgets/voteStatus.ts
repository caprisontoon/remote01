// 투표 상태를 나타내는 색. Dock의 작은 표시와 투표 위젯의 상태 표시가 같은 색을 쓴다 (2.17.14).
import type { RemoteData } from '../state/data';

type ActiveVoteStatus = Exclude<RemoteData['vote']['status'], 'idle'>;

/** 진행 = 빨강(방송 중 LIVE와 같은 뜻), 정지 = 주황(일시 정지와 같은 색), 예약 = 보라(켜진 아이콘의 파랑과 구분되게) */
export const VOTE_STATUS_CLASS: Record<ActiveVoteStatus, string> = {
  running: 'bg-danger text-white',
  paused: 'bg-warning text-text-on-warning',
  reserved: 'bg-reserved text-white',
};

/** Dock 아이콘 아래에 붙는 짧은 글자 */
export const VOTE_STATUS_SHORT: Record<ActiveVoteStatus, string> = { running: '진행', paused: '정지', reserved: '예약' };
