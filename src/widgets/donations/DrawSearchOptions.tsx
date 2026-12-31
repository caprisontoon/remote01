// 뽑기 검색 옵션 창 (p47~49): 뽑기 이름·기간·검색어를 정해 검색한다. 검색은 여는 쪽(DrawTab.tsx의 DrawSearch)이 한다.
import { useState } from 'react';
import type { DrawSearchQuery } from '../../api/backend';
import { ymd } from '../../lib/format';
import { Button, Modal, Segmented, fieldClass } from '../../components/ui';

type Period = 'today' | 'week' | 'month' | 'quarter';

const PERIODS: { value: Period; label: string }[] = [
  { value: 'today', label: '오늘' },
  { value: 'week', label: '최근 7일' },
  { value: 'month', label: '한 달' },
  { value: 'quarter', label: '3개월' },
];

/** 빠른 기간의 시작일·종료일 (종료일은 오늘) */
function rangeOf(period: Period): Pick<DrawSearchQuery, 'from' | 'to'> {
  const from = new Date();
  if (period === 'week') from.setDate(from.getDate() - 6); // 오늘까지 세어 7일
  if (period === 'month') from.setMonth(from.getMonth() - 1);
  if (period === 'quarter') from.setMonth(from.getMonth() - 3);
  return { from: ymd(from), to: ymd(new Date()) };
}

/** 검색 기본값: 최근 한 달, 모든 뽑기, 검색어 없음 */
export const defaultQuery = (): DrawSearchQuery => ({ boardId: 'all', ...rangeOf('month'), field: 'all', keyword: '' });

export function DrawSearchOptions({ boards, value, onClose, onSearch }: { boards: { id: string; name: string }[]; value: DrawSearchQuery; onClose: () => void; onSearch: (q: DrawSearchQuery) => void }) {
  const [q, setQ] = useState(value);
  // 날짜를 직접 고쳐 빠른 기간과 달라지면 아무것도 켜지 않는다
  const period = PERIODS.find(({ value: id }) => rangeOf(id).from === q.from && rangeOf(id).to === q.to)?.value;
  const label = 'mb-1.5 block text-caption font-semibold text-text-secondary';
  return (
    <Modal
      title="뽑기 검색 옵션"
      onClose={onClose}
      width="max-w-[400px]"
      footer={
        <>
          <Button variant="secondary" className="mr-auto" onClick={() => setQ(defaultQuery())}>초기화</Button>
          <Button className="min-w-[96px]" onClick={() => onSearch(q)}>검색</Button>
        </>
      }
    >
      <div className="p-4 space-y-4 text-body">
        <div>
          <label htmlFor="opt-board" className={label}>뽑기 이름</label>
          <select id="opt-board" className={`${fieldClass} select w-full`} value={q.boardId} onChange={(e) => setQ({ ...q, boardId: e.target.value })}>
            <option value="all">전체</option>
            {boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
        <div>
          <span className={label}>기간</span>
          <Segmented<Period | ''> value={period ?? ''} options={PERIODS} onChange={(id) => id && setQ({ ...q, ...rangeOf(id) })} />
          <div className="mt-2 flex items-center gap-2">
            <input aria-label="시작일" type="date" className={`${fieldClass} flex-1 min-w-0`} value={q.from} max={q.to} onChange={(e) => setQ({ ...q, from: e.target.value })} />
            <span className="text-text-tertiary">~</span>
            <input aria-label="종료일" type="date" className={`${fieldClass} flex-1 min-w-0`} value={q.to} min={q.from} onChange={(e) => setQ({ ...q, to: e.target.value })} />
          </div>
        </div>
        <div>
          <label htmlFor="opt-field" className={label}>검색어</label>
          {/* w-full을 함께 주면 폭 지정이 무시돼 입력칸이 창 밖으로 밀려난다 (2.17.22) */}
          <div className="flex gap-2">
            <select id="opt-field" className={`${fieldClass} select w-32 shrink-0`} value={q.field} onChange={(e) => setQ({ ...q, field: e.target.value as DrawSearchQuery['field'] })}>
              <option value="all">전체</option>
              <option value="nickname">닉네임 (ID)</option>
              <option value="cash">후원 금액</option>
              <option value="prize">당첨 내용</option>
            </select>
            <input aria-label="검색어 입력" placeholder="검색어 입력" className={`${fieldClass} flex-1 min-w-0`} value={q.keyword} onChange={(e) => setQ({ ...q, keyword: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && onSearch(q)} />
          </div>
        </div>
      </div>
    </Modal>
  );
}
