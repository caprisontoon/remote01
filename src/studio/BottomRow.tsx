// 미리보기 아래 줄: 장면(가로 썸네일 카드) + 오디오(채널 미터·볼륨)
import { Clock, Ellipsis, Gamepad2, Mic, MicOff, Monitor, Plus, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { Confirm, Popover } from '../components/ui';
import { Tag } from './parts';
import { addChannel, addScene, canAddChannel, deleteScene, duplicateScene, renameScene, reorderScene, selectScene, studioStore, updateChannel, type AudioChannel, type Scene } from './studioStore';

// ------------------------------------------------------------------ 장면

/** 장면 썸네일: 정지 화면 대신 장면 종류 아이콘 (전달서 §5-1: 정지 화면 추천, 목업은 아이콘) */
function thumbOf(scene: Scene) {
  const kinds = scene.sources.map((s) => s.kind);
  if (!kinds.length) return { Icon: Plus, bg: 'bg-[#08090b]' };
  if (kinds.includes('game')) return { Icon: Gamepad2, bg: 'bg-[#12261a]' };
  if (kinds.some((k) => k === 'display' || k === 'window' || k === 'webcam')) return { Icon: Monitor, bg: 'bg-[#1b2233]' };
  return { Icon: Clock, bg: 'bg-[#2a1e30]' };
}

export function ScenesRow() {
  const scenes = useStore(studioStore, (s) => s.scenes);
  const active = useStore(studioStore, (s) => s.activeSceneId);
  const isLive = useStore(studioStore, (s) => s.live.state === 'live');
  const newSceneId = useStore(studioStore, (s) => (s.highlight?.newScene ? s.highlight.sceneId : null));
  // 에이전트 계획 대기 중인 새 장면
  const planned = useStore(studioStore, (s) => s.agent.find((m) => m.plan?.status === 'pending' && m.plan.sceneName)?.plan?.sceneName ?? null);
  const [drag, setDrag] = useState<{ from: number; over: number | null } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active, scenes.length]);

  return (
    <section className="flex-1 min-w-0 flex flex-col rounded-card bg-surface border border-line overflow-hidden">
      <header className="h-10 shrink-0 flex items-center gap-2 px-3.5">
        <h2 className="text-title-widget">장면</h2>
        <span className="text-caption text-text-tertiary">{scenes.length}개</span>
        <span className="ml-auto text-micro text-text-tertiary">끌어서 순서 바꾸기</span>
      </header>
      <div className="flex-1 min-h-0 overflow-x-auto overflow-y-hidden px-3 pb-3">
        <ul ref={list} className="flex gap-2 h-full items-start pt-0.5 pr-1" onDragOver={(e) => e.preventDefault()}>
          {scenes.map((sc, i) => (
            <li
              key={sc.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move';
                setDrag({ from: i, over: null });
              }}
              onDragOver={(e) => {
                if (!drag) return;
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                const over = e.clientX < r.left + r.width / 2 ? i : i + 1;
                if (over !== drag.over) setDrag({ ...drag, over });
              }}
              onDrop={() => {
                if (drag?.over != null && drag.over !== drag.from && drag.over !== drag.from + 1) reorderScene(drag.from, drag.over);
                setDrag(null);
              }}
              onDragEnd={() => setDrag(null)}
              className={`relative shrink-0 ${drag?.from === i ? 'opacity-50' : ''}`}
            >
              {drag?.over === i && <span className="absolute -left-[5px] top-0 bottom-0 w-0.5 bg-live rounded-pill" />}
              {drag?.over === i + 1 && i === scenes.length - 1 && <span className="absolute -right-[5px] top-0 bottom-0 w-0.5 bg-live rounded-pill" />}
              <SceneCard scene={sc} active={sc.id === active} onAir={isLive && sc.id === active} isNew={sc.id === newSceneId} canDelete={scenes.length > 1} />
            </li>
          ))}
          {planned && (
            <li className="shrink-0 w-[140px] h-[109px] rounded-[8px] border border-dashed border-live bg-brand-tint flex flex-col items-center justify-center text-center">
              <span className="text-body font-bold text-link">{planned}</span>
              <span className="text-micro text-link mt-0.5">계획 승인 대기</span>
            </li>
          )}
          <li className="shrink-0">
            <button onClick={() => addScene()} className="w-[110px] h-[109px] rounded-[8px] border border-dashed border-line-control text-text-secondary hover:text-text hover:bg-surface-raised flex flex-col items-center justify-center gap-1.5">
              <Plus size={18} />
              <span className="text-caption font-semibold">장면 추가</span>
            </button>
          </li>
        </ul>
      </div>
    </section>
  );
}

function SceneCard({ scene, active, onAir, isNew, canDelete }: { scene: Scene; active: boolean; onAir: boolean; isNew: boolean; canDelete: boolean }) {
  const { Icon, bg } = thumbOf(scene);
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const [name, setName] = useState(scene.name);
  useEffect(() => setName(scene.name), [scene.name]);
  const commit = () => {
    renameScene(scene.id, name);
    setRenaming(false);
  };
  return (
    <div className={`w-[140px] h-[109px] rounded-[8px] overflow-hidden bg-surface-raised ${active ? 'ring-2 ring-live' : 'ring-1 ring-inset ring-line hover:ring-line-control'}`}>
      <button aria-label={`${scene.name} 장면`} aria-pressed={active} onClick={() => selectScene(scene.id)} className={`relative w-full h-[79px] ${bg} flex items-center justify-center text-white/45`}>
        <Icon size={20} strokeWidth={1.75} />
        <span className="absolute left-1.5 top-1.5 flex gap-1">
          {onAir && <Tag tone="danger">방송 중</Tag>}
          {isNew && <Tag tone="outline">방금 추가</Tag>}
        </span>
      </button>
      <div className="h-[30px] flex items-center gap-1 pl-2.5 pr-1">
        {renaming ? (
          <input
            autoFocus
            aria-label="장면 이름"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') {
                setName(scene.name);
                setRenaming(false);
              }
            }}
            className="flex-1 min-w-0 h-6 px-1.5 rounded-tag bg-surface border border-live text-caption text-text outline-none"
          />
        ) : (
          <span className={`flex-1 min-w-0 truncate text-caption ${active ? 'text-text font-bold' : 'text-text-secondary font-medium'}`}>{scene.name}</span>
        )}
        <button ref={more} aria-label={`${scene.name} 메뉴`} onClick={() => setMenu((v) => !v)} className="w-6 h-6 shrink-0 rounded-tag flex items-center justify-center text-text-tertiary hover:text-text hover:bg-surface">
          <Ellipsis size={14} />
        </button>
      </div>
      <Popover anchor={more.current} open={menu} onClose={() => setMenu(false)} side="top" className="w-36 py-1 !z-[14500]">
        {[
          ['이름 바꾸기', () => setRenaming(true)],
          ['복제', () => duplicateScene(scene.id)],
        ].map(([l, fn]) => (
          <button key={l as string} onClick={() => { setMenu(false); (fn as () => void)(); }} className="h-8 px-3 text-left text-body text-text hover:bg-surface-raised">
            {l as string}
          </button>
        ))}
        <button disabled={!canDelete} title={canDelete ? undefined : '장면이 하나뿐이라 지울 수 없어요'} onClick={() => { setMenu(false); setConfirmDel(true); }} className="h-8 px-3 text-left text-body text-danger-text hover:bg-surface-raised disabled:opacity-40">
          삭제
        </button>
      </Popover>
      {confirmDel && (
        <Confirm message={`「${scene.name}」 장면을 삭제할까요?`} note={`소스 ${scene.sources.length}개도 함께 지워져요.`} confirmLabel="삭제" danger onConfirm={() => { setConfirmDel(false); deleteScene(scene.id); }} onCancel={() => setConfirmDel(false)} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ 오디오

const SEGMENTS = 30;

export function AudioPanel() {
  const mixer = useStore(studioStore, (s) => s.mixer);
  const canAdd = useStore(studioStore, canAddChannel);
  const [mockLevels, setLevels] = useState<Record<string, number>>({});
  // 실제 송출 중이면 방송 화면 창이 보낸 소리 크기, 아니면 흉내
  const realLevels = useStore(studioStore, (s) => s.levels);
  const levels = realLevels ?? mockLevels;
  useEffect(() => {
    const t = setInterval(() => {
      const next: Record<string, number> = {};
      for (const c of studioStore.get().mixer) next[c.id] = c.kind === 'mic' ? 0.45 + Math.random() * 0.5 : 0.4 + Math.random() * 0.3;
      setLevels(next);
    }, 140);
    return () => clearInterval(t);
  }, []);
  return (
    <section className="w-[420px] shrink-0 flex flex-col rounded-card bg-surface border border-line overflow-hidden" style={{ width: 'clamp(320px, 29.2vw, 420px)' }}>
      <header className="h-10 shrink-0 flex items-center px-3.5">
        <h2 className="text-title-widget">오디오</h2>
        <button disabled={!canAdd} title={canAdd ? '채널 추가 (목업)' : '추가할 수 있는 채널이 없어요'} onClick={addChannel} className="ml-auto h-7 px-2 rounded-control flex items-center gap-1 text-caption font-semibold text-text-secondary hover:text-text hover:bg-surface-raised disabled:opacity-40">
          <Plus size={13} /> 채널
        </button>
      </header>
      <ul className="flex-1 min-h-0 overflow-y-auto px-3 pb-3 space-y-1.5">
        {mixer.map((c) => (
          <Channel key={c.id} c={c} level={levels[c.id] ?? 0} real={!!realLevels} />
        ))}
      </ul>
    </section>
  );
}

/** real: 실제 소리 크기(볼륨이 이미 적용됨). 아니면 흉내 값에 볼륨을 곱한다 */
function Channel({ c, level, real }: { c: AudioChannel; level: number; real: boolean }) {
  const on = c.muted ? 0 : Math.round(level * (real ? 1 : c.volume / 100) * SEGMENTS);
  const Icon = c.kind === 'mic' ? (c.muted ? MicOff : Mic) : c.muted ? VolumeX : Volume2;
  return (
    <li className="flex items-center gap-2.5 rounded-[8px] bg-surface-raised px-2 py-2">
      <button
        aria-label={c.muted ? `${c.name} 켜기` : `${c.name} 끄기`}
        aria-pressed={c.muted}
        onClick={() => updateChannel(c.id, { muted: !c.muted })}
        className={`w-8 h-8 shrink-0 rounded-control border flex items-center justify-center ${c.muted ? 'bg-danger-tint border-danger-line text-danger-text' : 'bg-surface border-line text-text-secondary hover:text-text'}`}
      >
        <Icon size={15} />
      </button>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-1.5">
          <span className="text-caption font-bold text-text shrink-0">{c.name}</span>
          <span className="text-micro text-text-tertiary truncate">{c.device}</span>
          <span className={`ml-auto text-caption font-num font-semibold shrink-0 ${c.muted ? 'text-danger-text' : 'text-text'}`}>{c.muted ? '음소거' : `${c.volume}%`}</span>
        </div>
        <div className="mt-1 flex gap-[2px]" aria-hidden>
          {Array.from({ length: SEGMENTS }, (_, i) => {
            const pct = (i + 1) / SEGMENTS;
            const color = i >= on ? 'bg-meter-off' : pct > 0.88 ? 'bg-danger' : pct > 0.7 ? 'bg-warning' : 'bg-meter-ok';
            return <span key={i} className={`flex-1 h-1.5 rounded-[1px] ${color}`} />;
          })}
        </div>
        <input
          type="range"
          aria-label={`${c.name} 볼륨`}
          min={0}
          max={100}
          value={c.volume}
          onChange={(e) => updateChannel(c.id, { volume: Number(e.target.value) })}
          className={`slider w-full mt-0.5 ${c.muted ? 'opacity-50' : ''}`}
          style={{ '--fill': `${c.volume}%` } as React.CSSProperties}
        />
      </div>
    </li>
  );
}
