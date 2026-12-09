// 위젯 id → 위젯 본문 컴포넌트. 캔버스(Canvas)·분리 창(Detached)·모바일 화면(MobileApp)이 모두 여기서 꺼내 그린다.
// 제목·아이콘·설명 같은 정보는 meta.ts에 있다 (이 파일은 컴포넌트를 불러오므로, 정보만 필요한 곳은 meta.ts를 쓴다).
// 새 위젯 추가: types.ts의 WidgetId → meta.ts의 WIDGETS·DOCK_ORDER·MOBILE_ORDER → 여기 WIDGET_COMPONENTS.
import type { ComponentType } from 'react';
import type { WidgetId } from '../types';
import Alerts from './Alerts';
import Chat from './Chat';
import Crew from './Crew';
import DonationList from './donations/DonationList';
import { DrawStock } from './DrawStock';
import Pending from './Pending';
import QuickControl from './QuickControl';
import ToneAd from './ToneAd';
import Usage from './Usage';
import VideoControl from './VideoControl';
import Volume from './Volume';
import VoteWidget from './VoteWidget';

/** 뽑기 잔여 수량 위젯: 후원 리스트 뽑기 탭의 [잔여 수량] 팝오버와 같은 표에 여백만 둘렀다 */
const DrawRemain = () => (
  <div className="p-3">
    <DrawStock />
  </div>
);

export const WIDGET_COMPONENTS: Record<WidgetId, ComponentType> = {
  donations: DonationList,
  quick: QuickControl,
  pending: Pending,
  volume: Volume,
  usage: Usage,
  alerts: Alerts,
  video: VideoControl,
  drawRemain: DrawRemain,
  vote: VoteWidget,
  crew: Crew,
  toneAd: ToneAd,
  chat: Chat,
};
