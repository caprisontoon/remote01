// 레이아웃 프리셋 (p12): 지금 위젯 배치를 이름 붙여 저장했다가 불러온다. 화면 오른쪽 가장자리 손잡이로 연다.
// 배치·프리셋 목록은 layoutStore(이 기기에 저장), 패널 열림은 uiStore.presetsOpen.
import { CloseIcon, LayersIcon, PencilIcon, TrashIcon } from '../components/icons';
import { useState } from 'react';
import { layoutStore } from '../state/app';
import { uiStore } from '../state/ui';
import { useStore } from '../state/store';
import { normalize, removeTile } from '../layout/grid';
import { useT } from '../lib/i18n';
import { Button, Confirm, IconButton, Modal, fieldClass } from '../components/ui';
import { uid } from '../api/mockData';
import { WIDGETS } from '../widgets/meta';
import type { Tiles, WidgetId } from '../types';

const countOf = (tiles: Tiles) => Object.keys(tiles).length;

/** 프리셋 적용: 지금 독립창으로 떠 있는 위젯은 빼고 놓는다 (캔버스와 창에 같은 위젯이 겹쳐 생기지 않게) */
function presetTiles(tiles: Tiles): Tiles {
  const detached = uiStore.get().detached.map((d) => d.id);
  let next = normalize(tiles);
  for (const id of detached) if (next[id]) next = removeTile(next, id);
  return normalize(next);
}
const names = (tiles: Tiles, t: (s: string) => string) => (Object.keys(tiles) as WidgetId[]).map((id) => t(WIDGETS[id].title)).join(', ');

/** 레이아웃 프리셋 (p12). 위젯 위치·크기를 저장했다가 불러온다. 사이드 모달, 바깥 클릭 시 닫힘. */
export function PresetsButton() {
  const t = useT();
  return (
    // 화면 오른쪽 가장자리 손잡이: 아이콘만 있으면 기능이 잘 안 보여 세로 글자 "프리셋"을 함께 둔다
    <button
      aria-label={t('레이아웃 프리셋')}
      title={t('레이아웃 프리셋')}
      onClick={() => uiStore.set({ presetsOpen: true })}
      className="fixed right-0 top-1/2 -translate-y-1/2 z-[9000] w-7 py-2.5 rounded-l-control bg-surface border border-r-0 border-line shadow-float text-text-secondary hover:text-text hover:bg-surface-raised hover:w-8 transition-all flex flex-col items-center gap-1.5"
    >
      <LayersIcon size={18} className="shrink-0" />
      <span className="text-micro font-semibold [writing-mode:vertical-rl] tracking-[0.2em]">{t('프리셋')}</span>
    </button>
  );
}

export function PresetsPanel() {
  const t = useT();
  const { tiles, presets, activePresetId } = useStore(layoutStore, (s) => s);
  // 이름 입력 창: 'new' = 현재 레이아웃 저장, 프리셋 id = 그 프리셋 이름 바꾸기, null = 닫힘
  const [naming, setNaming] = useState<'new' | string | null>(null);
  const [name, setName] = useState('');
  // 삭제할지 묻고 있는 프리셋 id. 되돌릴 수 없어 확인을 받는다 (2.17.9)
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const deleting = presets.find((p) => p.id === deletingId);
  const active = presets.find((p) => p.id === activePresetId);
  const close = () => uiStore.set({ presetsOpen: false });

  const openNaming = (target: 'new' | string, initial = '') => {
    setName(initial);
    setNaming(target);
  };
  const save = () => {
    const trimmed = name.trim();
    if (!trimmed || !naming) return;
    if (naming === 'new') {
      const p = { id: uid('preset'), name: trimmed, tiles, createdAt: Date.now() };
      layoutStore.set({ presets: [...presets, p], activePresetId: p.id });
    } else {
      layoutStore.set({ presets: presets.map((x) => (x.id === naming ? { ...x, name: trimmed } : x)) });
    }
    setName('');
    setNaming(null);
  };
  const remove = (id: string) => {
    layoutStore.set({ presets: presets.filter((p) => p.id !== id), activePresetId: activePresetId === id ? null : activePresetId });
    setDeletingId(null);
  };

  return (
    <div className="fixed inset-0 z-sheet" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="absolute inset-0 bg-scrim pointer-events-none" />
      <aside className="pop absolute right-0 top-0 bottom-0 w-[320px] max-w-full bg-surface border-l border-line shadow-float flex flex-col text-text">
        <div className="h-11 flex items-center justify-between pl-4 pr-2 border-b border-line">
          <h2 className="text-title-widget flex items-center gap-2"><LayersIcon size={19} className="text-link" /> {t('레이아웃 프리셋')}</h2>
          <IconButton label={t('닫기')} onClick={close}><CloseIcon size={16} /></IconButton>
        </div>
        <div className="flex-1 overflow-auto p-4 space-y-5 text-body">
          <section>
            <h3 className="text-caption font-semibold text-text-secondary mb-2">{t('현재 상태')}</h3>
            <div className="rounded-card border border-brand bg-brand-tint p-3">
              <div className="font-semibold">{active?.name ?? '사용자 설정'}</div>
              {/* 개수·위젯 이름은 합친 글자라 화면 번역이 못 하므로 여기서 번역한다 */}
              <div className="text-caption text-text-secondary mt-0.5">{t('위젯 {n}개', { n: countOf(tiles) })} · {names(tiles, t)}</div>
            </div>
          </section>
          <section>
            <h3 className="text-caption font-semibold text-text-secondary mb-2">{t('저장된 프리셋')}</h3>
            {presets.length === 0 && <p className="text-text-tertiary py-4 text-center">저장된 프리셋이 없습니다.</p>}
            <ul className="space-y-2">
              {presets.map((p) => (
                <li key={p.id} className={`group rounded-card border bg-surface-raised p-3 flex items-center gap-2 ${p.id === activePresetId ? 'border-brand' : 'border-line'}`}>
                  <button className="flex-1 min-w-0 text-left" onClick={() => { layoutStore.set({ tiles: presetTiles(p.tiles), activePresetId: p.id }); close(); }}>
                    <div className="font-semibold truncate">{p.name}</div>
                    <div className="text-caption text-text-secondary">{t('위젯 {n}개', { n: countOf(p.tiles) })}</div>
                  </button>
                  <button aria-label={`${p.name} ${t('이름 바꾸기')}`} title={t('이름 바꾸기')} onClick={() => openNaming(p.id, p.name)} className="p-1.5 rounded-control text-text-tertiary hover:text-text hover:bg-surface-sunken">
                    <PencilIcon size={17} />
                  </button>
                  <button aria-label={`${p.name} 삭제`} title={t('삭제')} onClick={() => setDeletingId(p.id)} className="p-1.5 rounded-control text-text-tertiary hover:text-danger hover:bg-surface-sunken">
                    <TrashIcon size={17} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div className="p-4 border-t border-line">
          <Button size="lg" className="w-full" onClick={() => openNaming('new')}>현재 레이아웃 저장</Button>
        </div>
      </aside>
      {naming && (
        <Modal
          title={t(naming === 'new' ? '프리셋 이름' : '프리셋 이름 바꾸기')}
          onClose={() => setNaming(null)}
          width="max-w-xs"
          footer={
            <>
              <Button variant="secondary" onClick={() => setNaming(null)}>{t('취소')}</Button>
              <Button disabled={!name.trim()} onClick={save}>{t('저장')}</Button>
            </>
          }
        >
          <div className="p-5">
            <input autoFocus maxLength={20} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} placeholder="예) 토크 방송" className={`${fieldClass} w-full h-[34px]`} />
          </div>
        </Modal>
      )}
      {deleting && (
        <Confirm
          danger
          confirmLabel={t('삭제')}
          message={t('프리셋을 삭제하시겠습니까?')}
          note={<><b translate="no" className="block truncate font-semibold text-text">{deleting.name}</b>{t('삭제한 프리셋은 되돌릴 수 없습니다.')}</>}
          onConfirm={() => remove(deleting.id)}
          onCancel={() => setDeletingId(null)}
        />
      )}
    </div>
  );
}
