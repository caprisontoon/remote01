// 후원 리스트 위젯: 통합 알림·게임·뽑기 탭과 머리줄 버튼(필터·정렬·검색). 캔버스에서 닫을 수 없는 고정 위젯이고, 모바일에서는 첫 화면이다.
// 위젯 폭에 따라 표 ↔ 카드를 고르고(useWidth), 탭 내용은 AlertList.tsx·DrawTab.tsx가 그린다.
import { useEffect, useState } from 'react';
import { api } from '../../state/app';
import { useData, useSettings, useWidth } from '../../lib/hooks';
import { useT } from '../../lib/i18n';
import type { ListTab } from '../../types';
import { Badge } from '../../components/ui';
import { WidgetHeader } from '../../shell/WidgetFrame';
import { AlertList } from './AlertList';
import { DrawTab, DrawToolbar } from './DrawTab';
import { FilterButton, SortButton } from './FilterSort';

const TABS: { id: ListTab; label: string }[] = [
  { id: 'all', label: '통합 알림' },
  { id: 'game', label: '게임' },
  { id: 'draw', label: '뽑기' },
];

// 위젯 폭 기준 (px, 글자 크기 100%일 때)
/** 이보다 좁으면 표 대신 카드. 절반 폭(약 640px)에서도 표를 유지한다 */
const CARD_WIDTH = 520;
/** 이보다 좁으면 머리줄 버튼은 아이콘만 (텍스트 크기 125·150%에서도 탭이 잘리지 않게) */
const ICON_ONLY_WIDTH = 640;
/** 이보다 좁으면 표는 유지하되 칸 기본 폭을 줄여 내용 칸을 남긴다 */
const DENSE_WIDTH = 900;

/** 후원 리스트 위젯 (p37~59). 닫기·압정·분리가 없는 고정 위젯이다. */
export default function DonationList() {
  const t = useT();
  const [tab, setTab] = useState<ListTab>('all');
  const [searching, setSearching] = useState(false);
  const unseen = useData((d) => d.unseen);
  const [ref, width] = useWidth<HTMLDivElement>();
  const scale = useSettings((s) => s.textScale) / 100;
  // 폭 기준은 모든 탭이 같다. 탭마다 다르면 같은 위젯이 탭을 바꿀 때 표↔카드로 달라 보인다 (2.17.9). 글자 크기에 비례해 넓힌다
  const narrowerThan = (limit: number) => width > 0 && width < limit * scale;
  const compact = narrowerThan(CARD_WIDTH);
  const dense = narrowerThan(DENSE_WIDTH);
  const iconOnly = narrowerThan(ICON_ONLY_WIDTH);

  // 보고 있는 탭은 확인한 것으로 처리 → 배지 off (p42 ⑤)
  useEffect(() => {
    if (unseen[tab] > 0) api.markSeen(tab);
  }, [tab, unseen]);

  return (
    <div ref={ref} className="h-full flex flex-col">
      {/* 탭(밑줄형)·필터·정렬은 위젯 제목과 같은 줄에 둔다 */}
      <WidgetHeader>
        <div role="tablist" className="flex items-stretch min-w-0 overflow-x-auto [scrollbar-width:none]">
          {TABS.map((x) => (
            <button
              key={x.id}
              role="tab"
              aria-selected={tab === x.id}
              onClick={() => { setTab(x.id); setSearching(false); }}
              className={`relative px-3 flex items-center gap-1.5 whitespace-nowrap text-body border-b-2 -mb-px transition-colors ${
                tab === x.id ? 'border-live text-text font-semibold' : 'border-transparent text-text-secondary hover:text-text'
              }`}
            >
              {t(x.label)}
              {tab !== x.id && <Badge count={unseen[x.id]} />}
            </button>
          ))}
        </div>
        <div className="ml-auto self-center flex items-center gap-1.5">
          {tab === 'all' && <FilterButton iconOnly={iconOnly} />}
          {tab === 'draw' ? <DrawToolbar searching={searching} onSearchChange={setSearching} iconOnly={iconOnly} /> : <SortButton iconOnly={iconOnly} />}
        </div>
      </WidgetHeader>
      <div className="flex-1 min-h-0">
        {tab === 'draw' ? <DrawTab compact={compact} dense={dense} searching={searching} /> : <AlertList tab={tab} compact={compact} dense={dense} />}
      </div>
    </div>
  );
}
