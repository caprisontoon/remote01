// 후원 리스트 머리줄의 필터·정렬 버튼과 그 창. 고른 값은 settingsStore(이 기기에 저장)에 둔다.
import { CheckIcon, CloseIcon, FilterIcon, SortIcon } from '../../components/icons';
import { useCallback, useState } from 'react';
import { api } from '../../state/app';
import { FILTER_GROUPS, FILTER_KINDS, FILTER_SHORT_LABEL, KIND_LABEL } from '../../lib/donation';
import { useSettings } from '../../lib/hooks';
import { useT } from '../../lib/i18n';
import type { DonationKind, SortOrder } from '../../types';
import { Popover } from '../../components/ui';

/** 헤더 오른쪽 작은 외곽선 버튼 (필터·정렬) */
const headButton = (on: boolean) =>
  `h-[30px] px-2.5 flex items-center gap-1.5 text-caption font-medium whitespace-nowrap transition-colors ${on ? 'soft-key soft-key-on' : 'soft-key'}`;

/**
 * 후원 필터 창 (p42 ①~③). 체크 즉시 적용, 닫기 또는 바깥 클릭 시 닫힘.
 * 네 칸 격자에 투네이션 후원을 먼저, 그 아래 유튜브(1칸)·치지직(1칸)·트위치(2칸)를 나란히 놓아 스크롤 없이 한눈에 보이게 한다 (2.17.22). 좁은 화면에서는 두 칸으로 쌓는다.
 */
export function FilterButton({ iconOnly }: { iconOnly?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const filters = useSettings((s) => s.filters);
  const close = useCallback(() => setOpen(false), []);
  const onCountOf = (kinds: DonationKind[]) => kinds.filter((k) => filters.includes(k)).length;
  const allOn = onCountOf(FILTER_KINDS) === FILTER_KINDS.length;
  /** 묶음 전체를 켜고 끈다: 모두 켜져 있으면 끄고, 하나라도 꺼져 있으면 모두 켠다 */
  const toggleAll = (kinds: DonationKind[]) => {
    const others = filters.filter((k) => !kinds.includes(k));
    api.updateSettings({ filters: onCountOf(kinds) === kinds.length ? others : [...others, ...kinds] });
  };
  const checkbox = (kinds: DonationKind[], label: string) => {
    const onCount = onCountOf(kinds);
    return (
      <input
        type="checkbox"
        className="check"
        aria-label={label}
        checked={onCount === kinds.length}
        ref={(input) => { if (input) input.indeterminate = onCount > 0 && onCount < kinds.length; }}
        onChange={() => toggleAll(kinds)}
      />
    );
  };
  const group = ({ title, columns, kinds }: (typeof FILTER_GROUPS)[number]) => (
    <fieldset key={title} className={`filter-group filter-group-${columns}`}>
      <legend className="sr-only">{t(title)}</legend>
      <label className="filter-group-title">
        {checkbox(kinds, t(title))}
        {t(title)}
      </label>
      <div className="filter-list">
        {kinds.map((k) => (
          <label key={k} className={`filter-item ${k === 'creatorTts' ? 'filter-item-wide' : ''}`}>
            {checkbox([k], KIND_LABEL[k])}
            {t(FILTER_SHORT_LABEL[k] ?? KIND_LABEL[k])}
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <>
      <button ref={setAnchor} aria-label={t('필터')} aria-expanded={open} onClick={() => setOpen((v) => !v)} className={headButton(!allOn)}>
        <FilterIcon size={16} />
        {!iconOnly && t('필터')}
      </button>
      <Popover anchor={anchor} open={open} onClose={close} align="right" className="w-[500px]">
        <div className="flex items-center justify-between pl-4 pr-3 h-11 shrink-0 border-b border-line">
          <label className="flex items-center gap-2 text-body font-semibold cursor-pointer">
            {checkbox(FILTER_KINDS, t('전체 선택'))}
            {t('전체 선택')}
            <span className="font-num text-caption font-medium text-text-tertiary">{onCountOf(FILTER_KINDS)}/{FILTER_KINDS.length}</span>
          </label>
          <button aria-label={t('닫기')} onClick={close} className="p-1 text-text-tertiary hover:text-text"><CloseIcon size={14} /></button>
        </div>
        <div className="filter-groups">
          {FILTER_GROUPS.map(group)}
        </div>
      </Popover>
    </>
  );
}

const SORTS: { id: SortOrder; label: string }[] = [
  { id: 'recent', label: '최근순' },
  { id: 'oldest', label: '나중순' },
  { id: 'high', label: '높은 금액순' },
  { id: 'low', label: '낮은 금액순' },
];

export function SortButton({ iconOnly }: { iconOnly?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const sort = useSettings((s) => s.sort);
  const close = useCallback(() => setOpen(false), []);
  const label = t(SORTS.find((s) => s.id === sort)!.label);
  return (
    <>
      <button ref={setAnchor} aria-label={t('정렬 옵션')} title={label} aria-expanded={open} onClick={() => setOpen((v) => !v)} className={headButton(false)}>
        <SortIcon size={16} />
        {!iconOnly && label}
      </button>
      <Popover anchor={anchor} open={open} onClose={close} align="right" className="w-40 py-1">
        {SORTS.map((s) => (
          <button key={s.id} onClick={() => { api.updateSettings({ sort: s.id }); close(); }} className="w-full flex items-center justify-between px-3 h-8 text-body hover:bg-surface-sunken">
            {t(s.label)} {sort === s.id && <CheckIcon size={14} className="text-link" />}
          </button>
        ))}
      </Popover>
    </>
  );
}
