// 후원 리스트 위젯(DonationList)의 탭들이 함께 쓰는 조각:
// 종류 표시(KindLabel·KindTag), 행 버튼(재생·차단·벽지), 썸네일 미리보기, 필터·정렬 버튼, 넓이를 끌어 바꾸는 표 머리글(ResizableTh).
// 행 버튼은 api(state/app.ts)를 바로 부르고, 필터·정렬·칸 넓이는 settingsStore(이 기기에 저장)에 둔다.
import { AddToBoardIcon, BanIcon, CheckIcon, CloseIcon, DetachIcon, FilterIcon, PlayIcon, SortIcon, UndoIcon } from '../../components/icons';
import { useCallback, useState, type ReactNode } from 'react';
import { api } from '../../state/app';
import { FILTER_GROUPS, FILTER_KINDS, KIND_LABEL, rowActions } from '../../lib/donation';
import { useSettings } from '../../lib/hooks';
import { useT } from '../../lib/i18n';
import { openUrl } from '../../platform';
import { kindColor, kindIconColor } from '../../lib/kindColors';
import { KIND_ICON } from '../../components/icons/kinds';
import type { Donation, DonationKind, SortOrder } from '../../types';
import { Popover, Tooltip } from '../../components/ui';

/** 후원 종류: 종류 색 아이콘 + 이름 (토큰 문서 §1-5) */
export function KindLabel({ kind, className = '' }: { kind: DonationKind; className?: string }) {
  const Icon = KIND_ICON[kind];
  return (
    <span className={`flex items-center gap-2 min-w-0 ${className}`}>
      <span className="kind-icon shrink-0" style={{ color: kindIconColor(kind) }}><Icon size={19} /></span>
      <span className="truncate" title={KIND_LABEL[kind]}>{KIND_LABEL[kind]}</span>
    </span>
  );
}

/** 대기 중인 후원 등의 종류 태그: 같은 색 1px 테두리 + 글자 (바탕 없음) */
export function KindTag({ kind, label }: { kind: DonationKind; label?: string }) {
  const c = kindColor(kind);
  const Icon = KIND_ICON[kind];
  return (
    <span className="shrink-0 px-1.5 h-5 inline-flex items-center rounded-tag border gap-1 text-micro font-bold" style={{ color: c, borderColor: c }}>
      <Icon size={13} />
      {label ?? KIND_LABEL[kind]}
    </span>
  );
}

/**
 * 행 기능 버튼: 재생 / 차단(차단 해제) / 벽지 (p41 ④-1, p39 표).
 * 차단은 평소 외곽선(빨간 아이콘)이고, 버튼에 마우스를 올렸을 때만 빨간 바탕이 된다 — 목록을 훑을 때 시선을 뺏지 않게.
 */
export function RowButtons({ d, blocked, compact }: { d: Donation; blocked: boolean; compact?: boolean }) {
  const t = useT();
  const showBlock = useSettings((s) => s.showBlockButton);
  const acts = rowActions(d);
  const btn = 'row-btn inline-flex items-center justify-center gap-1 text-micro font-bold';
  const size = compact ? 'h-[30px] px-3' : 'w-7 h-7';
  const items: ReactNode[] = [];
  if (acts.replay) {
    items.push(
      <Tooltip key="r" label={t('재생')}>
        <button aria-label={t('재생')} className={`${btn} ${size} solid-key`} onClick={(e) => { e.stopPropagation(); api.replay(d.id); }}>
          <PlayIcon size={14} />{compact && t('재생')}
        </button>
      </Tooltip>,
    );
  }
  if (acts.block && (showBlock || blocked)) {
    items.push(
      <Tooltip key="b" label={blocked ? t('차단 해제') : t('차단')}>
        <button
          aria-label={blocked ? t('차단 해제') : t('차단')}
          className={`${btn} ${size} ${blocked ? 'soft-key' : 'soft-key soft-key-danger'}`}
          onClick={(e) => { e.stopPropagation(); if (blocked) api.unblock(d.donorId); else api.block(d.donorId); }}
        >
          {blocked ? <UndoIcon size={15} /> : <BanIcon size={15} />}{compact && (blocked ? t('차단 해제') : t('차단'))}
        </button>
      </Tooltip>,
    );
  }
  if (acts.wallpaper) {
    items.push(
      <Tooltip key="w" label={t('벽지 등록')}>
        <button aria-label={t('벽지 등록')} className={`${btn} ${size} soft-key`} onClick={(e) => { e.stopPropagation(); api.registerWallpaper(d.id); }}>
          <AddToBoardIcon size={16} />{compact && t('벽지')}
        </button>
      </Tooltip>,
    );
  }
  return <div className="flex items-center gap-1">{items}</div>;
}

/** 썸네일 있는 후원의 마우스 오버 미리보기 (p41 ⑦). 영상은 '영상 보러 가기' 새 창 링크. */
export function ThumbPreview({ d }: { d: Donation }) {
  return (
    <div className="w-[240px] rounded-card overflow-hidden bg-surface border border-line shadow-float">
      <img src={d.thumbnail} alt="" className="w-full aspect-video object-cover bg-surface-raised" />
      <div className="p-2.5">
        <div className="text-micro font-bold text-text line-clamp-2">{d.kind === 'video' ? d.title : `${d.item} ${d.quantity ?? 1}개`}</div>
        {d.text && <div className="mt-1 text-micro text-text-secondary line-clamp-2">{d.text}</div>}
        {d.kind === 'video' && d.url && (
          <button className="mt-2 w-full h-7 soft-key soft-key-strong text-micro font-bold flex items-center justify-center gap-1" onClick={() => openUrl(d.url!)}>
            <DetachIcon size={14} /> 영상 보러 가기
          </button>
        )}
      </div>
    </div>
  );
}

/** 헤더 오른쪽 작은 외곽선 버튼 (필터·정렬) */
const headButton = (on: boolean) =>
  `h-[30px] px-2.5 flex items-center gap-1.5 text-caption font-medium whitespace-nowrap transition-colors ${on ? 'soft-key soft-key-on' : 'soft-key'}`;

/** 필터 모달 (p42 ①~③). 체크 즉시 적용, 닫기 또는 바깥 클릭 시 닫힘. */
export function FilterButton({ iconOnly }: { iconOnly?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const filters = useSettings((s) => s.filters);
  const close = useCallback(() => setOpen(false), []);
  const allOn = FILTER_KINDS.every((k) => filters.includes(k));
  /** 묶음 전체를 켜고 끈다: 모두 켜져 있으면 끄고, 하나라도 꺼져 있으면 모두 켠다 */
  const toggleAll = (kinds: DonationKind[]) => {
    const others = filters.filter((k) => !kinds.includes(k));
    api.updateSettings({ filters: kinds.every((k) => filters.includes(k)) ? others : [...others, ...kinds] });
  };
  const checkbox = (kinds: DonationKind[]) => {
    const onCount = kinds.filter((k) => filters.includes(k)).length;
    return (
      <input
        type="checkbox"
        className="check"
        checked={onCount === kinds.length}
        ref={(input) => { if (input) input.indeterminate = onCount > 0 && onCount < kinds.length; }}
        onChange={() => toggleAll(kinds)}
      />
    );
  };
  return (
    <>
      <button ref={setAnchor} aria-label={t('필터')} aria-expanded={open} onClick={() => setOpen((v) => !v)} className={headButton(!allOn)}>
        <FilterIcon size={16} />
        {!iconOnly && t('필터')}
      </button>
      <Popover anchor={anchor} open={open} onClose={close} align="right" className="w-[320px]">
        <div className="flex items-center justify-between px-4 h-11 shrink-0 border-b border-line">
          <label className="flex items-center gap-2 text-body font-semibold cursor-pointer">
            {checkbox(FILTER_KINDS)}
            {t('전체 선택')}
          </label>
          <button aria-label={t('닫기')} onClick={close} className="p-1 text-text-tertiary hover:text-text"><CloseIcon size={14} /></button>
        </div>
        <div className="overflow-auto">
          {FILTER_GROUPS.map(({ title, kinds }) => (
            <fieldset key={title} className="px-4 pt-2.5 pb-2 border-b border-line last:border-b-0">
              <legend className="sr-only">{t(title)}</legend>
              <label className="flex items-center gap-2 pb-1 text-caption font-bold text-text cursor-pointer">
                {checkbox(kinds)}
                {t(title)}
              </label>
              <div className="grid grid-cols-2 gap-x-4">
                {kinds.map((k) => (
                  <label key={k} className="flex items-center gap-2 py-1 text-body cursor-pointer">
                    {checkbox([k])}
                    {KIND_LABEL[k]}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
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

/** 끌어서 줄일 수 있는 칸의 최소 폭 (모든 칸이 같다, 2.17.17) */
const COL_MIN = 48;
/** 내용·상품 칸을 아직 끌지 않았을 때의 최소 폭 — 다른 칸을 넓혀도 이보다 좁아지지 않고, 대신 표가 가로로 길어진다 */
const FILL_MIN = 160;
/** 맨 끝 일시 칸이 남은 폭을 채울 때의 최소 폭 ("23시간" 정도가 잘리지 않는 폭) */
const REST_MIN = 72;

/**
 * 표 칸 하나의 넓이 규칙. col = 설정(columnWidths)에 저장하는 이름(예: 'all.nick').
 * 표에는 남은 폭을 채우는 칸이 늘 하나 있어야 나머지 칸이 정한 폭을 정확히 지킨다:
 * - 처음에는 fill 칸(내용·상품)이 채운다.
 * - 사용자가 fill 칸을 끌어 폭을 정하면 restOf로 그 칸을 가리키는 맨 끝 칸(일시)이 대신 채운다 (2.17.17).
 */
type ColSpec = { col: string; width?: number; fill?: boolean; restOf?: string };

/** 지금 남은 폭을 채우는 칸인지 */
const takesRest = (widths: Record<string, number>, c: ColSpec) => (c.fill ? widths[c.col] === undefined : c.restOf !== undefined && widths[c.restOf] !== undefined);

/** 칸의 지금 폭(px). 남은 폭을 채우는 칸이면 최소 폭. 끌어 정한 폭 → 없으면 기본 폭. 기본·최소 폭은 글자 크기에 비례 */
function colWidth(widths: Record<string, number>, scale: number, c: ColSpec) {
  if (takesRest(widths, c)) return Math.round((c.fill ? FILL_MIN : REST_MIN) * scale);
  return Math.max(Math.round(COL_MIN * scale), widths[c.col] ?? Math.round((c.width ?? COL_MIN) * scale));
}

/**
 * 표의 최소 폭 = 칸 폭의 합. 한 칸을 넓히면 다른 칸을 줄이지 않고 표 전체가 넓어진다(가로 스크롤).
 * fixedPx: 넓이 조절이 없는 칸(체크박스)의 폭 합 (100% 글자 크기 기준)
 */
export function useTableMinWidth(cols: ColSpec[], fixedPx: number) {
  const widths = useSettings((s) => s.columnWidths);
  const scale = useSettings((s) => s.textScale) / 100;
  return Math.round(fixedPx * scale) + cols.reduce((sum, c) => sum + colWidth(widths, scale, c), 0);
}

/**
 * 표 머리글 셀 넓이 조절 (v0.21 p38). 폭은 설정에 저장되어 다음 실행에도 유지된다.
 * - 머리글 줄에만 칸 사이 세로선을 보여 준다 (끌 수 있는 곳이라는 표시, 마우스를 올리면 파란색).
 * - 어느 선이든 선 왼쪽 칸의 폭을 바꾼다. 그래서 맨 끝 칸(일시)에는 손잡이가 없다 (2.17.17).
 * - 선을 두 번 누르면 그 칸을 기본 폭으로 되돌린다 (내용 칸은 다시 남은 폭을 채운다).
 *
 * 끄는 동안에는 React 상태를 바꾸지 않고 <th>와 <table>의 style을 직접 고친다.
 * 포인터가 움직일 때마다 설정(columnWidths)을 바꾸면 후원 목록 표 전체가 매번 다시 그려지고, 다른 창에도 설정이 매번 전송돼 끌기가 끊긴다.
 * 그래서 화면만 바로 고치고, 손을 뗄 때(pointerup) 한 번만 설정에 저장한다 → React가 같은 값으로 다시 그리므로 화면이 맞아떨어진다.
 * 끌기가 끊기면(pointercancel·캡처 잃음) 저장하지 않고 직접 고친 style을 원래대로 돌린다.
 */
export function ResizableTh({ children, className = '', ...spec }: ColSpec & { children: ReactNode; className?: string }) {
  const widths = useSettings((s) => s.columnWidths);
  // 기본 폭·최소 폭은 100% 글자 크기 기준 — 텍스트 크기 125·150%에서는 같은 비율로 넓힌다
  const scale = useSettings((s) => s.textScale) / 100;
  const width = colWidth(widths, scale, spec);
  const start = (e: React.PointerEvent) => {
    e.preventDefault();
    const handleEl = e.currentTarget as HTMLElement;
    const th = handleEl.parentElement!;
    const table = th.closest('table')!;
    const scroller = table.parentElement!;
    const startX = e.clientX;
    const startW = th.getBoundingClientRect().width;
    // 내용 칸을 처음 끌면, 남은 폭을 채우는 일을 맨 끝 칸(일시)에 넘긴다
    const restTh = takesRest(widths, spec) ? table.querySelector<HTMLElement>(`th[data-rest-of="${spec.col}"]`) : null;
    const restMin = Math.round(REST_MIN * scale);
    /** 끄는 칸을 뺀 나머지 칸들의 최소 폭 합 */
    const othersW = parseFloat(table.style.minWidth) - width - (restTh ? parseFloat(restTh.style.width) - restMin : 0);
    // 오른쪽으로 가로 스크롤해 둔 채 줄이면 표가 짧아지며 화면이 밀려 선이 마우스를 못 따라온다 → 끄는 동안은 지금 보이는 데까지 표 폭을 지킨다
    const visibleW = scroller.scrollLeft > 0 ? scroller.scrollLeft + scroller.clientWidth : 0;
    const original = { th: th.style.width, table: table.style.minWidth, rest: restTh?.style.width ?? '' };
    let moved = false;
    const next = (x: number) => Math.max(Math.round(COL_MIN * scale), Math.round(startW + x - startX));
    const move = (ev: PointerEvent) => {
      if (ev.clientX === startX && !moved) return;
      moved = true;
      const w = next(ev.clientX);
      th.style.width = `${w}px`;
      if (restTh) restTh.style.width = '';
      // 표 최소 폭도 같이 늘리고 줄여, 다른 칸이 밀려 줄어들지 않게
      table.style.minWidth = `${Math.max(othersW + w, visibleW)}px`;
    };
    const stop = () => {
      handleEl.removeEventListener('pointermove', move);
      handleEl.removeEventListener('pointerup', up);
      handleEl.removeEventListener('pointercancel', cancel);
      handleEl.removeEventListener('lostpointercapture', lost);
    };
    const up = (ev: PointerEvent) => {
      stop();
      if (!moved) return; // 누르기만 했으면 폭을 정한 것이 아니다
      const w = next(ev.clientX);
      // 저장한 폭이 전과 같으면 React가 다시 그리지 않으므로 표 폭은 여기서도 맞춘다
      table.style.minWidth = `${othersW + w}px`;
      api.updateSettings({ columnWidths: { ...widths, [spec.col]: w } });
    };
    // 끊기면(터치 제스처 등) 저장하지 않고 원래 폭으로
    const cancel = () => {
      stop();
      th.style.width = original.th;
      table.style.minWidth = original.table;
      if (restTh) restTh.style.width = original.rest;
    };
    // 캡처가 풀려도 버튼이 눌려 있으면 다시 잡고 계속 (Windows에서 손잡이 밖으로 빠르게 끌 때 등)
    const lost = (ev: PointerEvent) => {
      if (ev.buttons & 1 && handleEl.isConnected) {
        try {
          handleEl.setPointerCapture(e.pointerId);
          return;
        } catch {
          /* 다시 잡을 수 없으면 취소 */
        }
      }
      cancel();
    };
    // 손잡이가 포인터를 붙잡아, 끄는 동안 다른 곳의 움직임·터치가 끼어들지 않게 한다
    handleEl.setPointerCapture(e.pointerId);
    handleEl.addEventListener('pointermove', move);
    handleEl.addEventListener('pointerup', up);
    handleEl.addEventListener('pointercancel', cancel);
    handleEl.addEventListener('lostpointercapture', lost);
  };
  const reset = () => {
    const rest = { ...widths };
    delete rest[spec.col];
    api.updateSettings({ columnWidths: rest });
  };
  return (
    <th data-rest-of={spec.restOf} style={{ width: takesRest(widths, spec) ? undefined : width }} className={`relative h-8 px-2.5 text-caption text-text-secondary text-left whitespace-nowrap overflow-hidden text-ellipsis ${className}`}>
      {children}
      {spec.restOf ? null : (
        <span role="separator" aria-label="셀 넓이 조절" onPointerDown={start} onDoubleClick={reset} className="group/rs absolute -right-1 top-0 z-[1] h-full w-3 cursor-col-resize touch-none flex justify-center">
          <span className="my-2 w-px bg-line-strong/60 group-hover/rs:my-0 group-hover/rs:w-0.5 group-hover/rs:bg-live" />
        </span>
      )}
    </th>
  );
}
