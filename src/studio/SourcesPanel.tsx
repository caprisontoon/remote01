// 오른쪽 패널 [소스] 탭: 소스 목록 · 소스 추가 메뉴 · 소스 설정(드릴인) · 방송 중 에이전트 알림
import { ArrowDown, ArrowUp, ChevronLeft, ExternalLink, Eye, EyeOff, GripVertical, Link2, Lock, LockOpen, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { Popover } from '../components/ui';
import { Toggle } from '../components/primitives';
import { openUrl } from '../platform';
import { dismissNotice, focusAgent, noticeToPlan } from './agent';
import { capsStore, engine } from './engineClient';
import { Group, RangeField, SBtn, Seg, SrcIcon, Tag, inputCls } from './parts';
import {
  KIND_META,
  MEDIA_KINDS,
  TOON_KINDS,
  activeScene,
  addSource,
  moveSource,
  removeSource,
  reorderSource,
  sourceDesc,
  studioStore,
  updateSource,
  type SourceKind,
  type StudioSource,
} from './studioStore';

export function SourcesPanel() {
  const view = useStore(studioStore, (s) => s.sourceView);
  const selected = useStore(studioStore, (s) => activeScene(s).sources.find((x) => x.id === s.selectedSourceId) ?? null);
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {view === 'settings' && selected ? <SourceSettings src={selected} /> : <SourceList />}
      <AgentLauncher />
    </div>
  );
}

/** [소스] 탭 아래 고정: 어디서든 에이전트 부르기 (Ctrl+K) */
function AgentLauncher() {
  return (
    <div className="shrink-0 border-t border-line p-3">
      <button onClick={focusAgent} className="w-full h-10 px-3 rounded-control border border-line bg-surface-raised flex items-center gap-2 text-body text-text-tertiary hover:border-live hover:text-text-secondary">
        <Sparkles size={15} className="text-link" />
        에이전트에게 시키기…
        <kbd className="ml-auto h-6 px-1.5 rounded-tag border border-line bg-surface text-micro font-num text-text-secondary leading-[22px]">Ctrl K</kbd>
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ 목록

function SourceList() {
  const scene = useStore(studioStore, (s) => activeScene(s));
  const selectedId = useStore(studioStore, (s) => s.selectedSourceId);
  const fresh = useStore(studioStore, (s) => (s.highlight?.sceneId === s.activeSceneId ? s.highlight.sourceIds : null));
  const menuOpen = useStore(studioStore, (s) => s.addMenuOpen);
  // 처음 그릴 때도 팝오버가 붙을 수 있게 콜백 ref로 받는다 (미리보기의 [소스 추가]로 바로 열 때)
  const [addBtn, setAddBtn] = useState<HTMLButtonElement | null>(null);
  const [drag, setDrag] = useState<{ from: number; over: number | null } | null>(null);
  const setMenu = (v: boolean) => studioStore.set({ addMenuOpen: v });
  useEffect(() => {
    if (!menuOpen) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [menuOpen]);
  const empty = scene.sources.length === 0;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <NoticeCard />
      <div className="px-3.5 pt-3.5 flex items-start gap-2">
        <div className="min-w-0">
          <div className="text-micro text-text-tertiary truncate">{scene.name}</div>
          <div className="text-title-widget">
            소스 <span className="font-normal text-text-secondary">{scene.sources.length}개</span>
          </div>
        </div>
        <SBtn ref={setAddBtn} variant="primary" className="ml-auto" aria-expanded={menuOpen} onClick={() => setMenu(!menuOpen)}>
          <Plus size={15} /> 소스 추가
        </SBtn>
        <Popover anchor={addBtn} open={menuOpen} onClose={() => setMenu(false)} align="right" className="w-[420px] !z-[14500] !border-line-strong">
          <AddMenu onPick={() => setMenu(false)} />
        </Popover>
      </div>

      {empty ? (
        <div className="p-3.5 space-y-3">
          <p className="rounded-control bg-surface-raised px-3 py-2.5 text-caption text-text-secondary leading-relaxed">이 장면에는 아직 소스가 없어요. 투네이션 위젯은 주소 복사 없이 눌러서 바로 넣을 수 있어요.</p>
          <div className="flex items-center gap-1.5">
            <span className="text-caption font-bold text-text">투네이션 위젯</span>
            <Tag tone="brand" className="!bg-brand-tint !text-link">URL 복사 없음</Tag>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {TOON_KINDS.map((k) => (
              <WidgetTile key={k} kind={k} tall />
            ))}
          </div>
          <SBtn variant="secondary" className="w-full" onClick={() => setMenu(true)}>
            캡처·미디어 소스 보기
          </SBtn>
        </div>
      ) : (
        <>
          <p className="px-3.5 mt-1 text-micro text-text-tertiary">위에 있을수록 화면 앞에 보여요</p>
          <ul className="px-1.5 py-2" onDragOver={(e) => e.preventDefault()}>
            {scene.sources.map((src, i) => (
              <SourceRow
                key={src.id}
                src={src}
                index={i}
                count={scene.sources.length}
                selected={selectedId === src.id}
                fresh={!!fresh?.includes(src.id)}
                dragging={drag?.from === i}
                dropBefore={drag?.over === i}
                dropAfter={drag?.over === i + 1 && i === scene.sources.length - 1}
                onDragStart={() => setDrag({ from: i, over: null })}
                onDragOver={(over) => drag && over !== drag.over && setDrag({ ...drag, over })}
                onDrop={() => {
                  if (drag?.over != null && drag.over !== drag.from && drag.over !== drag.from + 1) reorderSource(drag.from, drag.over);
                  setDrag(null);
                }}
                onDragEnd={() => setDrag(null)}
              />
            ))}
          </ul>
          <div className="mx-3.5 pt-3 border-t border-line">
            <div className="flex items-center gap-1.5">
              <span className="text-caption font-semibold text-text-secondary">투네이션 위젯 바로 추가</span>
              <Tag tone="brand" className="!bg-brand-tint !text-link">URL 복사 없음</Tag>
            </div>
            <div className="mt-2 mb-3 flex flex-wrap gap-1.5">
              {TOON_KINDS.map((k) => (
                <button key={k} onClick={() => addSource(k)} className="h-7 px-2.5 rounded-control border border-brand-tint-line bg-brand-tint text-caption font-semibold text-link hover:brightness-110 flex items-center gap-1">
                  <Plus size={13} /> {KIND_META[k].short}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function SourceRow(p: {
  src: StudioSource;
  index: number;
  count: number;
  selected: boolean;
  fresh: boolean;
  dragging: boolean;
  dropBefore: boolean;
  dropAfter: boolean;
  onDragStart: () => void;
  onDragOver: (over: number) => void;
  onDrop: () => void;
  onDragEnd: () => void;
}) {
  const { src, index: i, selected } = p;
  const open = () => studioStore.set({ selectedSourceId: src.id, sourceView: 'settings' });
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        p.onDragStart();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect();
        p.onDragOver(e.clientY < r.top + r.height / 2 ? i : i + 1);
      }}
      onDrop={p.onDrop}
      onDragEnd={p.onDragEnd}
      className={`group relative h-12 flex items-center gap-2 pl-1 pr-1.5 rounded-control ${selected ? 'bg-brand-tint ring-1 ring-inset ring-brand-tint-line' : 'hover:bg-surface-raised'} ${p.dragging ? 'opacity-50' : ''}`}
    >
      {p.dropBefore && <span className="absolute left-1 right-1 -top-px h-0.5 bg-live rounded-pill" />}
      {p.dropAfter && <span className="absolute left-1 right-1 -bottom-px h-0.5 bg-live rounded-pill" />}
      <span aria-hidden className="w-4 shrink-0 flex justify-center text-text-tertiary opacity-45 group-hover:opacity-100 cursor-grab">
        <GripVertical size={14} />
      </span>
      <button onClick={open} className={`flex-1 min-w-0 flex items-center gap-2.5 text-left ${src.visible ? '' : 'opacity-[.62]'}`} aria-label={`${src.name} 설정`}>
        <SrcIcon kind={src.kind} variant="T" />
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            <span className={`truncate text-body font-semibold ${src.visible ? 'text-text' : 'text-text-tertiary line-through'}`}>{src.name}</span>
            {p.fresh && <Tag tone="outline">새로</Tag>}
          </span>
          <span className="block truncate text-micro text-text-tertiary">{sourceDesc(src)}</span>
        </span>
      </button>
      <span className={`flex items-center ${selected ? '' : 'hidden group-hover:flex group-focus-within:flex'}`}>
        <RowBtn label="위로" disabled={i === 0} onClick={() => moveSource(src.id, -1)}><ArrowUp size={14} /></RowBtn>
        <RowBtn label="아래로" disabled={i === p.count - 1} onClick={() => moveSource(src.id, 1)}><ArrowDown size={14} /></RowBtn>
        <RowBtn label="삭제" danger onClick={() => removeSource(src.id)}><Trash2 size={14} /></RowBtn>
      </span>
      <RowBtn label={src.visible ? '숨기기' : '보이기'} pressed={!src.visible} onClick={() => updateSource(src.id, { visible: !src.visible })}>{src.visible ? <Eye size={15} /> : <EyeOff size={15} />}</RowBtn>
      <RowBtn label={src.locked ? '잠금 해제' : '잠그기'} pressed={src.locked} strong={src.locked} onClick={() => updateSource(src.id, { locked: !src.locked })}>{src.locked ? <Lock size={14} /> : <LockOpen size={14} />}</RowBtn>
    </li>
  );
}

function RowBtn({ label, onClick, disabled, danger, strong, pressed, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; strong?: boolean; pressed?: boolean; children: React.ReactNode }) {
  return (
    <button
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`w-7 h-7 shrink-0 rounded-control flex items-center justify-center hover:bg-surface disabled:opacity-30 ${danger ? 'text-danger-text' : strong ? 'text-text' : 'text-text-tertiary hover:text-text'}`}
    >
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ 소스 추가 메뉴

function WidgetTile({ kind, tall, onPick }: { kind: SourceKind; tall?: boolean; onPick?: () => void }) {
  return (
    <button
      onClick={() => {
        addSource(kind);
        onPick?.();
      }}
      className={`${tall ? 'h-16' : 'h-14'} px-2.5 rounded-[8px] bg-brand-tint border border-brand-tint-line flex items-center gap-2.5 text-left hover:brightness-110`}
    >
      <SrcIcon kind={kind} size={30} />
      <span className="min-w-0">
        <span className="block text-body font-bold text-text truncate">{KIND_META[kind].short}</span>
        <span className="block text-micro text-text-secondary truncate">{KIND_META[kind].desc}</span>
      </span>
    </button>
  );
}

function AddMenu({ onPick }: { onPick: () => void }) {
  return (
    <div className="p-3 space-y-3">
      <div className="flex items-center gap-1.5">
        <span className="text-caption font-bold text-text">투네이션 위젯</span>
        <Tag tone="brand">URL 없이 바로 추가</Tag>
        <span className="ml-auto text-micro text-text-tertiary">로그인한 계정으로 연결</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {TOON_KINDS.map((k) => (
          <WidgetTile key={k} kind={k} onPick={onPick} />
        ))}
      </div>
      <div className="pt-3 border-t border-line">
        <div className="text-caption font-semibold text-text-secondary mb-2">캡처·미디어</div>
        <div className="grid grid-cols-3 gap-1.5">
          {MEDIA_KINDS.map((k) => {
            const label = KIND_META[k].short;
            return (
              <button key={k} onClick={() => { addSource(k); onPick(); }} className="h-10 px-2.5 rounded-control bg-surface-raised border border-line flex items-center gap-2 text-caption font-semibold text-text hover:border-line-control">
                <SrcIcon kind={k} size={20} />
                {label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 방송 중 에이전트 먼저 알림

function NoticeCard() {
  const notice = useStore(studioStore, (s) => s.notice);
  if (!notice) return null;
  return (
    <div className="mx-3 mt-3 rounded-card border border-warning-line bg-warning-tint p-3 flex gap-2.5">
      <Sparkles size={16} className="shrink-0 mt-0.5 text-warning" />
      <div className="min-w-0">
        <div className="text-body font-bold text-text">{notice.title}</div>
        <p className="mt-0.5 text-caption text-text-secondary leading-relaxed">{notice.text}</p>
        <div className="mt-2 flex gap-1.5">
          <SBtn size="sm" variant="warning" onClick={noticeToPlan}>계획 만들기</SBtn>
          <SBtn size="sm" variant="secondary" onClick={dismissNotice}>괜찮아요</SBtn>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 소스 설정 (드릴인)

const EFFECTS: [string, string][] = [['bounce', '통통'], ['fade', '페이드'], ['slide', '슬라이드'], ['zoom', '확대']];
const THEMES: [string, string][] = [['basic', '기본'], ['bubble', '말풍선'], ['neon', '네온'], ['minimal', '미니멀']];

function SourceSettings({ src }: { src: StudioSource }) {
  const screens = useStore(capsStore, (x) => x.caps?.screens);
  const scene = useStore(studioStore, (s) => activeScene(s));
  const o = src.options ?? {};
  const set = (k: string, v: string | number | boolean) => updateSource(src.id, { options: { ...o, [k]: v } });
  const num = (k: string, d: number) => Number(o[k] ?? d);
  const toon = !!KIND_META[src.kind].toonation;
  const back = () => studioStore.set({ sourceView: 'list' });

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <header className="shrink-0 h-14 flex items-center gap-2 pl-1.5 pr-2 border-b border-line">
        <button aria-label="목록으로" onClick={back} className="w-8 h-8 rounded-control flex items-center justify-center text-text-secondary hover:text-text hover:bg-surface-raised">
          <ChevronLeft size={17} />
        </button>
        <SrcIcon kind={src.kind} size={24} variant="T" />
        <div className="min-w-0 flex-1">
          <input aria-label="소스 이름" value={src.name} onChange={(e) => updateSource(src.id, { name: e.target.value })} className="w-full bg-transparent text-body font-bold text-text outline-none rounded-tag focus:ring-1 focus:ring-live px-0.5" />
          <div className="text-micro text-text-tertiary truncate px-0.5">{scene.name} · {toon ? '위젯' : KIND_META[src.kind].label}</div>
        </div>
        <RowBtn label={src.visible ? '숨기기' : '보이기'} pressed={!src.visible} onClick={() => updateSource(src.id, { visible: !src.visible })}>{src.visible ? <Eye size={15} /> : <EyeOff size={15} />}</RowBtn>
        <RowBtn label={src.locked ? '잠금 해제' : '잠그기'} pressed={src.locked} strong={src.locked} onClick={() => updateSource(src.id, { locked: !src.locked })}>{src.locked ? <Lock size={14} /> : <LockOpen size={14} />}</RowBtn>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
        {toon && (
          <p className="rounded-control bg-brand-tint border border-brand-tint-line px-3 py-2.5 flex gap-2 text-caption text-text-secondary leading-relaxed">
            <Link2 size={15} className="shrink-0 mt-0.5 text-link" />
            <span>
              <b className="text-text">로그인한 계정의 위젯이 자동으로 연결돼요.</b> URL은 입력하지 않아도 돼요. 바꾼 설정은 미리보기에 바로 보여요.
            </span>
          </p>
        )}

        {src.kind === 'toonAlert' && (
          <>
            <Group title="표시" summary={`${num('duration', 5)}초 · ${EFFECTS.find((e) => e[0] === o.effect)?.[1] ?? '통통'} · ${num('fontSize', 28)}px`}>
              <RangeField label="표시 시간" value={num('duration', 5)} min={2} max={15} unit="초" ends onChange={(v) => set('duration', v)} />
              <Field label="등장 효과">
                <Seg label="등장 효과" value={String(o.effect ?? 'bounce')} options={EFFECTS} onChange={(v) => set('effect', v)} />
              </Field>
              <RangeField label="글자 크기" value={num('fontSize', 28)} min={16} max={48} unit="px" onChange={(v) => set('fontSize', v)} />
            </Group>
            <Group title="후원 조건" summary={`${num('minAmount', 1000).toLocaleString()}캐시 이상 · TTS ${o.tts ? '켬' : '끔'}`}>
              <Field label="최소 금액">
                <div className="relative">
                  <input
                    inputMode="numeric"
                    aria-label="최소 금액"
                    value={num('minAmount', 1000).toLocaleString()}
                    onChange={(e) => set('minAmount', Number(e.target.value.replace(/[^\d]/g, '')) || 0)}
                    className={`${inputCls} pr-16 font-num font-semibold`}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-caption text-text-tertiary">캐시 이상</span>
                </div>
              </Field>
              <ToggleRow label="TTS로 읽기" desc="후원 메시지를 음성으로 읽어요" on={!!o.tts} onChange={(v) => set('tts', v)} />
            </Group>
            <Group title="소리" defaultOpen={false} summary={`${String(o.sound ?? '기본 알림음')} · ${num('soundVolume', 70)}%`}>
              <Field label="알림음">
                <select aria-label="알림음" value={String(o.sound ?? '기본 알림음')} onChange={(e) => set('sound', e.target.value)} className={inputCls}>
                  {['기본 알림음', '띠링', '박수', '없음'].map((x) => <option key={x}>{x}</option>)}
                </select>
              </Field>
              <RangeField label="볼륨" value={num('soundVolume', 70)} min={0} max={100} unit="%" onChange={(v) => set('soundVolume', v)} />
            </Group>
          </>
        )}

        {src.kind === 'toonChat' && (
          <>
            <Group title="표시" summary={`${THEMES.find((e) => e[0] === o.theme)?.[1] ?? '기본'} · ${num('fontSize', 20)}px · ${num('lines', 12)}줄`}>
              <Field label="테마">
                <Seg label="테마" value={String(o.theme ?? 'basic')} options={THEMES} onChange={(v) => set('theme', v)} />
              </Field>
              <RangeField label="글자 크기" value={num('fontSize', 20)} min={12} max={36} unit="px" onChange={(v) => set('fontSize', v)} />
              <RangeField label="표시 줄 수" value={num('lines', 12)} min={4} max={30} unit="줄" onChange={(v) => set('lines', v)} />
            </Group>
            <Group title="필터" summary={o.hideBots ? '봇 숨김' : '봇 보임'}>
              <ToggleRow label="봇 숨기기" desc="Nightbot 같은 봇 채팅을 숨겨요" on={!!o.hideBots} onChange={(v) => set('hideBots', v)} />
            </Group>
          </>
        )}

        {src.kind === 'toonGoal' && (
          <Group title="내용" summary={String(o.title ?? '')}>
            <Field label="제목">
              <input aria-label="제목" value={String(o.title ?? '')} onChange={(e) => set('title', e.target.value)} className={inputCls} />
            </Field>
            <NumField label="목표 금액" value={num('target', 500000)} onChange={(v) => set('target', v)} />
            <NumField label="현재 금액" value={num('current', 0)} onChange={(v) => set('current', v)} />
          </Group>
        )}

        {src.kind === 'toonCrew' && (
          <Group title="표시" summary={`${num('rows', 5)}명`}>
            <RangeField label="표시 인원" value={num('rows', 5)} min={3} max={10} unit="명" onChange={(v) => set('rows', v)} />
          </Group>
        )}

        {src.kind === 'toonVote' && (
          <Group title="표시">
            <ToggleRow label="비율 보이기" desc="항목별 득표 비율을 함께 보여요" on={o.showPercent !== false} onChange={(v) => set('showPercent', v)} />
          </Group>
        )}

        {src.kind === 'text' && (
          <Group title="문구" summary={String(o.text ?? '')}>
            <Field label="문구">
              <input aria-label="문구" value={String(o.text ?? '')} onChange={(e) => set('text', e.target.value)} className={inputCls} />
            </Field>
          </Group>
        )}

        {(['game', 'display', 'window', 'webcam', 'image'] as SourceKind[]).includes(src.kind) && (
          <Group title={src.kind === 'image' ? '파일' : '장치'} summary={KIND_META[src.kind].desc}>
            <Field label={src.kind === 'webcam' ? '카메라' : src.kind === 'image' ? '이미지 파일' : '캡처 대상'}>
              {screens?.length && (src.kind === 'display' || src.kind === 'game' || src.kind === 'window') ? (
                <select aria-label="대상" className={inputCls} value={String(o.screenId ?? screens[0].id)} onChange={(e) => set('screenId', e.target.value)}>
                  {screens.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              ) : (
                <select aria-label="대상" className={inputCls} defaultValue={KIND_META[src.kind].desc}>
                  <option>{src.kind === 'webcam' && engine ? '기본 카메라' : KIND_META[src.kind].desc}</option>
                  {!engine && <option>{src.kind === 'webcam' ? 'OBS Virtual Camera' : src.kind === 'image' ? '파일 선택…' : '모니터 2 · 1920×1080'}</option>}
                </select>
              )}
            </Field>
            <p className="text-micro text-text-tertiary">
              {!engine
                ? '목업: 실제 장치 목록은 송출 엔진을 붙일 때 연결돼요.'
                : src.kind === 'game' || src.kind === 'window'
                  ? '1단계에서는 게임·창 캡처도 고른 모니터 화면 전체를 보내요. (게임만 따로 잡는 기능은 다음 단계)'
                  : src.kind === 'image'
                    ? '이미지 파일 고르기는 다음 단계예요.'
                    : src.kind === 'webcam'
                      ? '방송에는 기본 카메라가 나가요. 미리보기에는 카메라를 띄우지 않아요.'
                      : '방송에 이 모니터 화면이 나가요.'}
            </p>
          </Group>
        )}

        <Group title="위치·크기" defaultOpen={false} summary={`${Math.round(src.x * 1920)}, ${Math.round(src.y * 1080)} · ${Math.round(src.w * 1920)}×${Math.round(src.h * 1080)}`}>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['X', 'x', 1920],
                ['Y', 'y', 1080],
                ['너비', 'w', 1920],
                ['높이', 'h', 1080],
              ] as const
            ).map(([l, k, base]) => (
              <label key={k} className="block">
                <span className="text-caption text-text-secondary">{l}</span>
                <input
                  type="number"
                  aria-label={l}
                  disabled={src.locked}
                  value={Math.round(src[k] * base)}
                  onChange={(e) => updateSource(src.id, { [k]: Number(e.target.value) / base })}
                  className={`${inputCls} mt-1 font-num`}
                />
              </label>
            ))}
          </div>
          {src.locked && <p className="text-micro text-text-tertiary">잠긴 소스는 위치를 바꿀 수 없어요.</p>}
        </Group>

        {toon && (
          <button onClick={() => openUrl('https://toon.at/')} className="flex items-center gap-1 px-1 text-caption font-semibold text-link hover:underline">
            크리에이터 페이지의 전체 설정 항목 보기 <ExternalLink size={12} />
          </button>
        )}
      </div>

      {toon && (
        <div className="shrink-0 border-t border-line p-3 space-y-2">
          <button disabled className="w-full h-10 rounded-control bg-surface-sunken border border-line text-body font-semibold text-text-tertiary cursor-not-allowed">
            크리에이터 페이지에 저장
          </button>
          <p className="flex gap-2 text-micro text-text-tertiary leading-relaxed">
            <Tag tone="muted">준비 중</Tag>
            위젯 설정 서버 API가 열리면 저장할 수 있어요. 지금은 이 PC 미리보기에만 반영돼요.
          </p>
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-caption text-text-secondary mb-1">{label}</div>
      {children}
    </div>
  );
}

function NumField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <Field label={label}>
      <input inputMode="numeric" aria-label={label} value={value.toLocaleString()} onChange={(e) => onChange(Number(e.target.value.replace(/[^\d]/g, '')) || 0)} className={`${inputCls} font-num`} />
    </Field>
  );
}

function ToggleRow({ label, desc, on, onChange }: { label: string; desc?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="text-body font-semibold text-text">{label}</div>
        {desc && <div className="text-micro text-text-tertiary">{desc}</div>}
      </div>
      <Toggle on={on} onChange={onChange} label={label} />
    </div>
  );
}
