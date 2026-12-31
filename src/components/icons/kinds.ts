// 후원 종류 아이콘 (그리는 규칙은 shape.tsx). 후원 리스트와 대기 중인 후원의 종류 이름 앞에 종류 색(kindColors.ts)으로 그린다.
// 작게(13~19px) 보이므로 조각 수를 줄이고 굵게 그린다. 플랫폼 후원은 색이 플랫폼, 그림이 종류(구독·선물 등)를 뜻한다.
import type { DonationKind } from '../../types';
import { CrewIcon, DrawBoxIcon, MegaphoneIcon, PencilIcon, VoteIcon } from './index';
import { box, circle, createIcon, fill, line, type RemoteIcon } from './shape';

/** 물음표 (럭키박스·플레이). 24×24에서 y는 물음표 위쪽 위치 */
const question = (y: number) => [line(`M9.6 ${y + 1.6}a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2.8-1.2 1.6`, 2.2), circle(12, y + 8.6, 1.35)];

const Bubble = createIcon({
  front: [fill('M6 3.4h12A3.6 3.6 0 0 1 21.6 7v7a3.6 3.6 0 0 1-3.6 3.6h-5.4l-5 4v-4H6A3.6 3.6 0 0 1 2.4 14V7A3.6 3.6 0 0 1 6 3.4z', 1)],
  holes: [line('M7.4 8.4h9.2', 2.2), line('M7.4 12.8h5.4', 2.2)],
});
/** 시그니처: 크리에이터가 등록한 곡에 맞춰 춤을 추는 후원이라 춤추는 사람 + 음표 (서명이 아니다, 2.17.21) */
const Dance = createIcon({
  front: [circle(8.6, 4.6, 2.9), line('M2 7.6l4.8 3.2 6-1', 2.8), line('M7.8 10.8l.6 4.4', 4.2), line('M8 15.4L4 21.4', 3), line('M8.8 15.4l4.6 1.8-1 4.4', 3)],
  back: [line('M20.2 10.6V3l2.2 1.7', 2.3), circle(18.7, 10.9, 2.6)],
});
const Bolt = createIcon({ front: [fill('M13.4 3L5.2 13.4h5.4L9.6 21 18.8 10.4h-5.6z', 2.4)] });
const Mic = createIcon({ front: [box(7.6, 2, 8.8, 13, 4.4)], back: [line('M4.2 11.4a7.8 7.8 0 0 0 15.6 0', 2.8), line('M12 19.4v2', 2.8)] });
const Film = createIcon({ front: [box(1.8, 4, 20.4, 16, 4.6)], holes: [fill('M10 8.8l5.4 3.2-5.4 3.2z', 1.8)] });
const Wheel = createIcon({
  front: [circle(12, 13.4, 9)],
  holes: [line('M12 6.4v14', 2), line('M5.9 9.9l12.2 7', 2), line('M18.1 9.9l-12.2 7', 2)],
  back: [fill('M9.8 1.8h4.4L12 5z', 1.6)],
});
const Heart = createIcon({ front: [fill('M12 20.2C7 17 3.2 13.4 3.2 9.2A4.6 4.6 0 0 1 12 7.4a4.6 4.6 0 0 1 8.8 1.8c0 4.2-3.8 7.8-8.8 11z', 1.8)] });
const Flag = createIcon({ front: [fill('M8.6 4.2h11.2l-2.8 4.4 2.8 4.4H8.6z', 2)], back: [line('M5 3.2v17.8', 3)] });
const Gift = createIcon({
  front: [box(3, 11.6, 18, 10, 2.6)],
  holes: [line('M12 11.6v10', 2.4)],
  back: [box(1.8, 6.4, 20.4, 5.6, 1.8), line('M12 6C8.4 6 6.8 4.8 7.8 3.4S11.4 3 12 6c.6-3 3.2-4 4.2-2.6S15.6 6 12 6z', 2)],
});
const LuckyBox = createIcon({ front: [box(2.4, 8.2, 19.2, 13.8, 3.4)], holes: question(10.2), back: [box(1.6, 2, 20.8, 5.4, 2)] });
const Quiz = createIcon({ front: [circle(12, 12, 10)], holes: question(6.8) });
const Gamepad = createIcon({
  front: [fill('M7.4 6.4h9.2a5.4 5.4 0 0 1 5.2 4.6l.6 4.4a2.9 2.9 0 0 1-5.2 2.2l-1.6-1.8H8.4l-1.6 1.8a2.9 2.9 0 0 1-5.2-2.2l.6-4.4a5.4 5.4 0 0 1 5.2-4.6z', 1)],
  holes: [line('M8 9v4', 2), line('M6 11h4', 2), circle(16, 11, 1.5)],
});
const Star = createIcon({ front: [fill('M12 3.4l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9-5.3-2.9-5.3 2.9 1.1-5.9-4.3-4.1 5.9-.8z', 2.4)] });
const Coin = createIcon({ front: [circle(12, 12, 10)], holes: [line('M6.8 8.6l2.4 7L12 9.8l2.8 5.8 2.4-7', 2.2)] });
const Crown = createIcon({ front: [fill('M3.4 7l4.7 3.7L12 4.2l3.9 6.5L20.6 7l-1.5 9.4H4.9z', 2.4)], back: [line('M5.2 20.8h13.6', 2.6)] });
const Cheese = createIcon({ front: [box(2.2, 11.2, 19.6, 9.6, 2.4)], holes: [circle(7.4, 15.2, 1.9), circle(13.2, 17.4, 1.5), circle(17.4, 14.2, 1.6)], back: [fill('M4 9.6L15.4 4c3 .4 4.8 2.4 5.2 5.6z', 2)] });
const Gem = createIcon({ front: [fill('M12 2.8l7.2 9.4L12 21.2l-7.2-9z', 2.2)], holes: [line('M7.4 12.6l4.6 1.8 4.6-1.8', 1.8)] });

export const KIND_ICON: Record<DonationKind, RemoteIcon> = {
  text: Bubble,
  game: Gamepad,
  signature: Dance,
  mini: Bolt,
  voice: Mic,
  video: Film,
  roulette: Wheel,
  wishlist: Heart,
  vote: VoteIcon,
  quest: Flag,
  drawing: PencilIcon,
  gift: Gift,
  luckybox: LuckyBox,
  play: Quiz,
  draw: DrawBoxIcon,
  crew: CrewIcon,
  creatorTts: MegaphoneIcon,
  ytSubscribe: Star,
  ytSuperchat: Coin,
  ytMembership: Crown,
  chzzkSubscribe: Star,
  chzzkCheese: Cheese,
  twitchSubscribe: Star,
  twitchFollow: Heart,
  twitchBits: Gem,
  twitchGiftSub: Gift,
  twitchGiftSubCount: Gift,
  twitchRaid: CrewIcon,
};
