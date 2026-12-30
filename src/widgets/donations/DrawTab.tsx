// 후원 리스트 > 뽑기 탭: 뽑기 후원 목록(미완료가 위), 여러 개 골라 완료 처리, 잔여 수량 팝오버, 뽑기 검색.
// 목록은 dataStore.donations 중 뽑기, 검색은 api.searchDraws(최근 순 최대 1,000건).
import { Box, ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { api } from '../../state/app';
import type { DrawSearchQuery } from '../../api/backend';
import { relativeTime, sortDraws } from '../../lib/donation';
import { useData, useNow } from '../../lib/hooks';
import { ymd } from '../../lib/format';
import { useT } from '../../lib/i18n';
import type { Donation } from '../../types';
import { Button, Cash, Confirm, Empty, Modal, Popover, Tooltip, fieldClass } from '../../components/ui';
import { DrawStock } from '../DrawStock';
import { ResizableTh, RowButtons, useTableMinWidth } from './parts';

/** 검색 기본값: 최근 한 달, 모든 뽑기, 검색어 없음 */
const defaultQuery = (): DrawSearchQuery => {
  const to = new Date();
  const from = new Date();
  from.setMonth(from.getMonth() - 1);
  return { boardId: 'all', from: ymd(from), to: ymd(to), field: 'all', keyword: '' };
};

/** 뽑기 탭 (p45~49, 반응형 p54~59). */
export function DrawTab({ compact, dense, searching }: { compact: boolean; dense: boolean; searching: boolean }) {
  const donations = useData((d) => d.donations);
  const list = useMemo(() => sortDraws(donations.filter((d) => d.kind === 'draw')), [donations]);
  if (searching) return <DrawSearch compact={compact} dense={dense} />;
  return <DrawRows list={list} compact={compact} dense={dense} selectable />;
}

/** 뽑기 탭 툴바 오른쪽: 잔여 수량 / 검색 버튼 */
export function DrawToolbar({ searching, onSearchChange, iconOnly }: { searching: boolean; onSearchChange: (v: boolean) => void; iconOnly?: boolean }) {
  const t = useT();
  const hasConsumable = useData((d) => d.drawBoards.some((b) => b.consumable));
  const [stockOpen, setStockOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const close = useCallback(() => setStockOpen(false), []);
  const head = 'h-[30px] px-2.5 rounded-control border flex items-center gap-1.5 text-caption font-medium whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed';
  return (
    <div className="flex items-center gap-1.5">
      <Tooltip label={hasConsumable ? t('잔여 수량') : '상품 소진형 뽑기가 없습니다'} side="bottom">
        <button ref={setAnchor} disabled={!hasConsumable} aria-label={t('잔여 수량')} onClick={() => setStockOpen((v) => !v)} className={`${head} bg-surface border-line-control text-text-secondary hover:text-text hover:bg-surface-raised`}>
          <Box size={14} /> {!iconOnly && t('잔여 수량')}
        </button>
      </Tooltip>
      <Popover anchor={anchor} open={stockOpen} onClose={close} align="right" className="w-64 p-3">
        <div className="mb-2 text-title-widget">뽑기 잔여 수량</div>
        <DrawStock />
      </Popover>
      <Tooltip label={searching ? t('닫기') : t('검색')} side="bottom">
        <button aria-label={searching ? '검색 닫기' : '뽑기 검색'} onClick={() => onSearchChange(!searching)} className={`${head} ${searching ? 'border-brand bg-brand-tint text-link' : 'bg-surface border-line-control text-text-secondary hover:text-text hover:bg-surface-raised'}`}>
          {searching ? <X size={14} /> : <Search size={14} />}
        </button>
      </Tooltip>
    </div>
  );
}

/**
 * 뽑기 목록 (표 또는 카드). selectable이면 체크해서 [완료 처리]할 수 있다 — 검색 결과에서는 끈다.
 * 완료 처리할 수 있는 것은 아직 완료하지 않은 항목뿐이다 (open_ = 미완료 목록).
 */
function DrawRows({ list, compact, dense, selectable }: { list: Donation[]; compact: boolean; dense: boolean; selectable: boolean }) {
  const t = useT();
  const now = useNow(15_000);
  const playingIds = useData((d) => d.playingIds);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // 칸 기본 폭. 중간 폭(dense)에서는 줄여서, 통합 알림 탭과 같은 폭(650px)부터 가로 스크롤이 생기게 한다 (2.17.9)
  const col = dense ? { nick: 122, cash: 88, name: 90 } : { nick: 170, cash: 96, name: 120 };
  // 표 최소 폭 (체크박스 58px 포함)
  const tableMin = useTableMinWidth([{ col: 'draw.nick', width: col.nick }, { col: 'draw.cash', width: col.cash }, { col: 'draw.name', width: col.name }, { col: 'draw.prize', fill: true }, { col: 'draw.time', width: 132, min: 72 }], selectable ? 58 : 0);
  const open_ = list.filter((d) => !d.completed);
  const allChecked = open_.length > 0 && open_.every((d) => checked.has(d.id));
  const sel = [...checked].filter((id) => open_.some((d) => d.id === id));

  const toggle = (id: string) => setChecked((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const toggleAll = () => setChecked(allChecked ? new Set() : new Set(open_.map((d) => d.id)));
  const complete = () => {
    api.completeDraws(sel);
    setChecked(new Set());
    setConfirm(false);
    setMenuOpen(false);
  };

  if (list.length === 0) return <Empty>아직 받은 뽑기 후원이 없습니다.</Empty>;

  const confirmDialog = confirm && (
    <Confirm danger confirmLabel={t('완료 처리')} message={'선택한 항목을 모두 완료 처리하시겠습니까?'} note="※ 완료 처리한 항목은 취소할 수 없습니다." onConfirm={complete} onCancel={() => setConfirm(false)} />
  );

  if (compact) {
    return (
      <div className="h-full flex flex-col">
        {selectable && (
          <div className="flex items-center justify-between px-[14px] h-10 border-b border-line text-caption">
            <label className="flex items-center gap-2 font-semibold text-text"><input type="checkbox" className="accent-brand" checked={allChecked} onChange={toggleAll} /> {t('전체 선택')}</label>
            {sel.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-text-secondary">{allChecked ? '전체 선택' : `${sel.length}개 선택`}</span>
                <Button size="sm" onClick={() => setConfirm(true)}>{t('완료 처리')}</Button>
              </div>
            )}
          </div>
        )}
        <ul className="flex-1 overflow-auto">
          {list.map((d) => (
            <li key={d.id} data-id={d.id} className={`border-b border-line-subtle ${d.completed ? 'muted-row text-text-tertiary' : playingIds.includes(d.id) ? 'playing-row' : ''}`}>
              <div className="flex gap-2 px-[14px] py-2.5">
                {selectable && <input type="checkbox" aria-label="선택" className="accent-brand mt-1" disabled={d.completed} checked={checked.has(d.id)} onChange={() => toggle(d.id)} />}
                <button className="flex-1 min-w-0 text-left" onClick={() => setOpen((v) => (v === d.id ? null : d.id))}>
                  <div className="flex justify-between gap-2">
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <span translate="no" className={`max-w-full truncate shrink-0 font-semibold ${d.completed ? '' : 'text-text'}`}>{d.nickname}</span>
                      <span className="min-w-0 truncate text-micro text-text-tertiary">{d.account}</span>
                    </div>
                    <div className="text-right shrink-0">
                      <Cash value={d.cash} className={d.completed ? '' : 'text-text'} />
                      <div className="text-caption text-text-tertiary flex items-center gap-0.5 justify-end">{relativeTime(d.createdAt, now)}{open === d.id ? <ChevronUp size={11} /> : <ChevronDown size={11} />}</div>
                    </div>
                  </div>
                  <div className={`mt-1 ${d.completed ? '' : 'text-text-body'} ${open === d.id ? '' : 'truncate'}`} translate="no">{d.title} / <b className="font-semibold">{d.item}</b></div>
                </button>
              </div>
              {open === d.id && <div className="px-[14px] pb-3 pl-10"><RowButtons d={d} blocked={false} compact /></div>}
            </li>
          ))}
        </ul>
        {confirmDialog}
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto">
      <table className="w-full table-fixed border-collapse text-body" style={{ minWidth: tableMin }}>
        <thead className="sticky top-0 z-10 bg-surface-sunken">
          <tr>
            {selectable && (
              <th className="w-[58px] h-8 pl-[14px] pr-1 text-left">
                <div className="relative flex items-center gap-0.5">
                  <Tooltip label="완료" side="bottom">
                    <input type="checkbox" aria-label="전체 선택" className="accent-brand" checked={allChecked} onChange={toggleAll} />
                  </Tooltip>
                  {sel.length > 0 && (
                    <Tooltip label="완료" side="bottom">
                      <button aria-label="완료 메뉴" onClick={() => setMenuOpen((v) => !v)} className="p-0.5 rounded-tag text-text-secondary hover:bg-surface-raised"><ChevronDown size={13} /></button>
                    </Tooltip>
                  )}
                  {menuOpen && sel.length > 0 && (
                    <div className="pop absolute left-0 top-6 z-50 w-28 py-1 rounded-card bg-surface border border-line shadow-float">
                      <button onClick={() => setConfirm(true)} className="w-full h-8 px-3 text-left text-body font-semibold text-text hover:bg-surface-sunken">{t('완료 처리')}</button>
                    </div>
                  )}
                </div>
              </th>
            )}
            <ResizableTh col="draw.nick" width={col.nick}>{t('닉네임(ID)')}</ResizableTh>
            <ResizableTh col="draw.cash" width={col.cash} className="text-right">{t('후원 캐시')}</ResizableTh>
            <ResizableTh col="draw.name" width={col.name}>뽑기 이름</ResizableTh>
            <ResizableTh col="draw.prize" fill>상품</ResizableTh>
            <ResizableTh col="draw.time" width={132} min={72} handle="left" className="!px-[14px] text-right">{t('일시')}</ResizableTh>
          </tr>
        </thead>
        <tbody>
          {list.map((d) => (
            <tr key={d.id} data-id={d.id} tabIndex={0} className={`group h-[46px] border-b border-line-subtle ${d.completed ? 'muted-row text-text-tertiary' : playingIds.includes(d.id) ? 'playing-row text-text-body' : 'text-text-body hover:bg-surface-sunken'}`}>
              {selectable && (
                <td className="pl-[14px] pr-1"><input type="checkbox" aria-label="선택" className="accent-brand" disabled={d.completed} checked={checked.has(d.id)} onChange={() => toggle(d.id)} /></td>
              )}
              <td className={`px-2.5 ${selectable ? '' : 'pl-[14px]'}`}>
                <div className="flex items-baseline gap-1.5 min-w-0">
                  <span translate="no" className={`max-w-full truncate shrink-0 font-semibold ${d.completed ? '' : 'text-text'}`}>{d.nickname}</span>
                  <span className="min-w-0 truncate text-micro text-text-tertiary">{d.account}</span>
                </div>
              </td>
              <td className={`px-2.5 text-right ${d.completed ? '' : 'text-text'}`}><Cash value={d.cash} /></td>
              <td className="px-2.5 truncate" title={d.title}>{d.title}</td>
              <td className={`px-2.5 truncate font-semibold ${d.completed ? '' : 'text-text'}`} title={d.item} translate="no">{d.item}</td>
              <td className="pl-1.5 pr-[14px] text-right">
                <div className="group-hover:hidden group-focus-visible:hidden group-has-[:focus-visible]:hidden text-caption text-text-tertiary">{relativeTime(d.createdAt, now)}</div>
                <div className="hidden group-hover:flex group-focus-visible:flex group-has-[:focus-visible]:flex justify-end"><RowButtons d={d} blocked={false} /></div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {confirmDialog}
    </div>
  );
}

/** 뽑기 검색 (p47~49). 검색 옵션은 모달, 결과는 최근 순 최대 1,000건. */
function DrawSearch({ compact, dense }: { compact: boolean; dense: boolean }) {
  const boards = useData((d) => d.drawBoards);
  const [query, setQuery] = useState<DrawSearchQuery>(defaultQuery);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [results, setResults] = useState<Donation[] | null>(null);
  const [loading, setLoading] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const run = async (q: DrawSearchQuery) => {
    setLoading(true);
    const r = await api.searchDraws(q);
    setLoading(false);
    setResults(r.items);
    if (r.overLimit) api.toast('검색 결과가 1,000건이 초과되었습니다.\n※ 최근 순으로 1,000건 까지만 검색 결과를 보실 수 있습니다.', 'info', 5000);
  };

  const optionsLink = (
    <button className="text-link font-semibold underline underline-offset-2" onClick={() => setOptionsOpen(true)}>검색 옵션</button>
  );

  return (
    <div className="h-full flex flex-col">
      <form className="flex items-center gap-2 px-[14px] py-2 border-b border-line" onSubmit={(e) => { e.preventDefault(); run(query); }}>
        <div className="relative flex-1">
          <input ref={input} value={query.keyword} onChange={(e) => setQuery({ ...query, keyword: e.target.value })} placeholder="뽑기 검색" className={`${fieldClass} w-full pr-7`} />
          {query.keyword && (
            <button type="button" aria-label="검색어 지우기" onClick={() => { setQuery({ ...query, keyword: '' }); input.current?.focus(); }} className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-text-tertiary hover:text-text"><X size={13} /></button>
          )}
        </div>
        <Button type="submit" size="sm">검색</Button>
        <span className="text-caption shrink-0">{optionsLink}</span>
      </form>
      <div className="flex-1 min-h-0">
        {loading ? (
          <Empty>검색 중…</Empty>
        ) : results === null ? (
          <Empty>{'뽑기 검색 입니다.\n상세한 검색은 검색 옵션을 사용해 보세요.'}</Empty>
        ) : results.length === 0 ? (
          <Empty>{'일치하는 결과가 없습니다.\n뽑기 이름, 기간, 금액 등의 검색 옵션을 사용해 보세요.'}</Empty>
        ) : (
          <DrawRows list={results} compact={compact} dense={dense} selectable={false} />
        )}
      </div>
      {optionsOpen && (
        <SearchOptions
          boards={boards.map((b) => ({ id: b.id, name: b.name }))}
          value={query}
          onClose={() => setOptionsOpen(false)}
          onSearch={(q) => { setQuery(q); setOptionsOpen(false); run(q); }}
        />
      )}
    </div>
  );
}

function SearchOptions({ boards, value, onClose, onSearch }: { boards: { id: string; name: string }[]; value: DrawSearchQuery; onClose: () => void; onSearch: (q: DrawSearchQuery) => void }) {
  const [q, setQ] = useState(value);
  const field = `${fieldClass} w-full`;
  return (
    <Modal title="뽑기 검색 옵션" onClose={onClose} footer={<Button onClick={() => onSearch(q)}>검색</Button>}>
      <div className="p-5 grid grid-cols-[72px_1fr] gap-x-3 gap-y-3 items-center text-body">
        <label htmlFor="opt-board" className="font-semibold text-text-secondary">뽑기 이름</label>
        <select id="opt-board" className={field} value={q.boardId} onChange={(e) => setQ({ ...q, boardId: e.target.value })}>
          <option value="all">전체</option>
          {boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <span className="font-semibold text-text-secondary">기간</span>
        <div className="flex items-center gap-1.5">
          <input aria-label="시작일" type="date" className={field} value={q.from} max={q.to} onChange={(e) => setQ({ ...q, from: e.target.value })} />
          <span>~</span>
          <input aria-label="종료일" type="date" className={field} value={q.to} min={q.from} onChange={(e) => setQ({ ...q, to: e.target.value })} />
        </div>
        <label htmlFor="opt-field" className="font-semibold text-text-secondary">검색어</label>
        <div className="flex gap-1.5">
          <select id="opt-field" className={`${field} w-28 shrink-0`} value={q.field} onChange={(e) => setQ({ ...q, field: e.target.value as DrawSearchQuery['field'] })}>
            <option value="all">전체</option>
            <option value="nickname">닉네임 (ID)</option>
            <option value="cash">후원 금액</option>
            <option value="prize">당첨 내용</option>
          </select>
          <input aria-label="검색어 입력" placeholder="검색어 입력" className={field} value={q.keyword} onChange={(e) => setQ({ ...q, keyword: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && onSearch(q)} />
        </div>
      </div>
    </Modal>
  );
}
