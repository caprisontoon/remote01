import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Lock,
  Mic,
  MicOff,
  Plus,
  Radio,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  TriangleAlert,
  Undo2,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { uiStore } from '../state/ui';
import { useNow } from '../lib/hooks';
import { desktop } from '../platform';
import { Modal } from '../components/ui';
import { Button, Toggle, fieldClass } from '../components/primitives';

/** 아이콘 + 글자 버튼: 한 줄로 가운데 정렬 */
const Btn = ({ className = '', ...props }: React.ComponentProps<typeof Button>) => <Button {...props} className={`inline-flex items-center justify-center gap-1.5 ${className}`} />;
import { WindowControls } from '../shell/TitleBar';
import { Preview } from './Preview';
import { EXAMPLES, applyPlan, cancelPlan, fixCheck, runAgent, runChecks, startStream, stopStream, undo } from './agent';
import {
  KIND_META,
  activeScene,
  addScene,
  addSource,
  moveSource,
  removeSource,
  streamReady,
  studioStore,
  updateSource,
  type SourceKind,
  type StreamSettings,
  type StudioSource,
} from './studioStore';

/**
 * 방송 스튜디오 (목업) — 리모컨 안의 투네이션 전용 방송 프로그램.
 * 장면·소스·미리보기·오디오 믹서, 투네이션 위젯(URL 없이 추가), 위젯 설정(화면만), 유튜브 송출 설정, AI 방송 에이전트.
 * 실제 캡처·인코딩·송출은 다음 단계에서 OBS 엔진(별도 프로세스)으로 붙인다.
 */
export function StudioPage() {
  const [streamOpen, setStreamOpen] = useState(false);
  const panel = useStore(studioStore, (s) => s.panel);
  return (
    <div className="fixed inset-0 z-[14000] flex flex-col bg-canvas text-text">
      <TopBar onOpenStream={() => setStreamOpen(true)} />
      <div className="flex-1 min-h-0 flex gap-2 p-2">
        <ScenesColumn />
        <div className="flex-1 min-w-0 flex flex-col gap-2">
          <div className="flex-1 min-h-0">
            <Preview />
          </div>
          <Mixer />
        </div>
        <aside className="w-[340px] shrink-0 flex flex-col rounded-card bg-surface border border-line overflow-hidden">
          <div role="tablist" className="flex shrink-0 border-b border-line">
            {(
              [
                ['sources', '소스'],
                ['agent', 'AI 에이전트'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={panel === id}
                onClick={() => studioStore.set({ panel: id })}
                className={`flex-1 h-10 flex items-center justify-center gap-1.5 text-body font-semibold border-b-2 -mb-px ${panel === id ? 'border-live text-text' : 'border-transparent text-text-secondary hover:text-text'}`}
              >
                {id === 'agent' && <Sparkles size={14} />} {label}
              </button>
            ))}
          </div>
          {panel === 'sources' ? <SourcesPanel /> : <AgentPanel onOpenStream={() => setStreamOpen(true)} />}
        </aside>
      </div>
      {streamOpen && <StreamSettingsModal onClose={() => setStreamOpen(false)} />}
    </div>
  );
}

// ------------------------------------------------------------------ 상단 바

function TopBar({ onOpenStream }: { onOpenStream: () => void }) {
  const live = useStore(studioStore, (s) => s.live);
  const stats = useStore(studioStore, (s) => s.stats);
  const ready = useStore(studioStore, (s) => streamReady(s.stream));
  const now = useNow();
  const [confirmStop, setConfirmStop] = useState(false);
  const elapsed = live.state === 'live' ? Math.floor((now - live.since) / 1000) : 0;
  const hms = `${String(Math.floor(elapsed / 3600)).padStart(2, '0')}:${String(Math.floor(elapsed / 60) % 60).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;
  const start = () => {
    if (!ready) return onOpenStream();
    startStream();
  };
  return (
    <header className={`shrink-0 h-[52px] flex items-center gap-2 px-2 border-b border-line ${desktop ? 'app-drag' : ''}`}>
      <button onClick={() => uiStore.set({ studioOpen: false })} className="app-no-drag h-9 px-2.5 rounded-control border border-line flex items-center gap-1.5 text-body text-text-secondary hover:text-text hover:bg-surface-raised">
        <ArrowLeft size={15} /> 리모컨
      </button>
      <div className="flex items-center gap-2 min-w-0">
        <Radio size={18} className="text-live shrink-0" />
        <span className="text-title-widget truncate">방송 스튜디오</span>
        <span className="shrink-0 px-1.5 py-0.5 rounded-tag bg-warning/20 text-warning text-micro font-bold">목업</span>
      </div>
      <div className="flex-1" />
      {live.state === 'live' && (
        <div className="app-no-drag hidden md:flex items-center gap-3 text-caption font-num text-text-secondary">
          <span className="flex items-center gap-1.5 text-danger font-bold"><span className="w-2 h-2 rounded-pill bg-danger blink" /> LIVE {hms}</span>
          <span>{stats.kbps.toLocaleString()} kbps</span>
          <span>{stats.fps} fps</span>
          <span>CPU {stats.cpu}%</span>
          <span className={stats.dropped ? 'text-warning' : ''}>끊김 {stats.dropped}</span>
        </div>
      )}
      <div className="app-no-drag flex items-center gap-1.5">
        <Btn variant="secondary" size="sm" onClick={runChecks}>
          <ShieldCheck size={14} /> 방송 전 점검
        </Btn>
        <Btn variant="secondary" size="sm" onClick={onOpenStream}>
          <Settings2 size={14} /> 송출 설정
        </Btn>
        {live.state === 'off' && (
          <Btn size="sm" className="!bg-danger hover:!opacity-90" onClick={start}>
            <span className="w-2 h-2 rounded-pill bg-white" /> 방송 시작
          </Btn>
        )}
        {live.state === 'starting' && <Btn size="sm" disabled>연결 중…</Btn>}
        {live.state === 'stopping' && <Btn size="sm" disabled>종료 중…</Btn>}
        {live.state === 'live' && (
          <Btn size="sm" variant="outline" onClick={() => setConfirmStop(true)}>
            방송 종료
          </Btn>
        )}
      </div>
      <WindowControls narrow />
      {confirmStop && (
        <Modal title="방송 종료" onClose={() => setConfirmStop(false)} footer={<><Btn variant="secondary" onClick={() => setConfirmStop(false)}>취소</Btn><Btn variant="danger" onClick={() => { setConfirmStop(false); stopStream(); }}>방송 종료</Btn></>}>
          <p className="p-5 text-body">유튜브 방송을 종료할까요?</p>
        </Modal>
      )}
    </header>
  );
}

// ------------------------------------------------------------------ 장면

function ScenesColumn() {
  const scenes = useStore(studioStore, (s) => s.scenes);
  const active = useStore(studioStore, (s) => s.activeSceneId);
  return (
    <nav className="w-[180px] shrink-0 flex flex-col rounded-card bg-surface border border-line overflow-hidden">
      <div className="h-10 shrink-0 flex items-center justify-between pl-3 pr-1.5 border-b border-line">
        <span className="text-body font-semibold">장면</span>
        <button aria-label="장면 추가" onClick={() => addScene()} className="w-7 h-7 rounded-control flex items-center justify-center text-text-secondary hover:text-text hover:bg-surface-raised"><Plus size={15} /></button>
      </div>
      <ul className="flex-1 overflow-auto p-1.5 space-y-1">
        {scenes.map((s) => (
          <li key={s.id}>
            <button
              onClick={() => studioStore.set({ activeSceneId: s.id, selectedSourceId: null })}
              className={`w-full h-9 px-2.5 rounded-control text-left text-body truncate ${active === s.id ? 'bg-brand-tint text-text font-semibold shadow-[inset_3px_0_0_rgb(var(--live))]' : 'text-text-secondary hover:text-text hover:bg-surface-raised'}`}
            >
              {s.name}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// ------------------------------------------------------------------ 소스

const ADD_GROUPS: { title: string; kinds: SourceKind[] }[] = [
  { title: '투네이션 위젯 (URL 없이 바로 추가)', kinds: ['toonAlert', 'toonChat', 'toonGoal', 'toonCrew', 'toonVote'] },
  { title: '캡처·미디어', kinds: ['game', 'display', 'window', 'webcam', 'image', 'text'] },
];

function SourcesPanel() {
  const scene = useStore(studioStore, (s) => activeScene(s));
  const selectedId = useStore(studioStore, (s) => s.selectedSourceId);
  const [adding, setAdding] = useState(false);
  const selected = scene.sources.find((x) => x.id === selectedId) ?? null;
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="h-10 shrink-0 flex items-center justify-between pl-3 pr-1.5 border-b border-line-subtle">
        <span className="text-caption font-semibold text-text-secondary truncate">「{scene.name}」 소스</span>
        <Btn size="sm" variant="secondary" onClick={() => setAdding((v) => !v)}><Plus size={13} /> 소스 추가</Btn>
      </div>
      {adding && (
        <div className="shrink-0 p-2.5 space-y-2.5 border-b border-line bg-surface-raised">
          {ADD_GROUPS.map((g) => (
            <div key={g.title}>
              <div className="text-micro font-semibold text-text-tertiary mb-1">{g.title}</div>
              <div className="flex flex-wrap gap-1">
                {g.kinds.map((k) => (
                  <button key={k} onClick={() => { addSource(k); setAdding(false); }} className={`h-7 px-2 rounded-control border text-caption font-semibold ${KIND_META[k].toonation ? 'border-brand-tint-line bg-brand-tint text-link' : 'border-line-strong bg-surface text-text'} hover:opacity-80`}>
                    {KIND_META[k].label.replace('투네이션 ', '')}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <ul className={`${selected ? 'max-h-[40%]' : 'flex-1'} shrink-0 overflow-auto py-1`}>
        {scene.sources.map((src, i) => (
          <li key={src.id} className={`group flex items-center gap-1 h-9 pl-3 pr-1.5 ${selectedId === src.id ? 'bg-brand-tint' : 'hover:bg-surface-raised'}`}>
            <button onClick={() => studioStore.set({ selectedSourceId: src.id })} className="flex-1 min-w-0 text-left text-body truncate">
              {KIND_META[src.kind].toonation && <span className="mr-1 px-1 rounded-tag bg-brand text-text-on-brand text-micro font-bold">T</span>}
              <span className={src.visible ? 'text-text' : 'text-text-tertiary line-through'}>{src.name}</span>
            </button>
            <IconBtn label={src.visible ? '숨기기' : '보이기'} onClick={() => updateSource(src.id, { visible: !src.visible })}>{src.visible ? <Eye size={14} /> : <EyeOff size={14} />}</IconBtn>
            <IconBtn label={src.locked ? '잠금 해제' : '잠그기'} onClick={() => updateSource(src.id, { locked: !src.locked })}>{src.locked ? <Lock size={13} /> : <Unlock size={13} />}</IconBtn>
            <IconBtn label="위로" disabled={i === 0} onClick={() => moveSource(src.id, -1)}><ChevronUp size={14} /></IconBtn>
            <IconBtn label="아래로" disabled={i === scene.sources.length - 1} onClick={() => moveSource(src.id, 1)}><ChevronDown size={14} /></IconBtn>
            <IconBtn label="삭제" onClick={() => removeSource(src.id)}><Trash2 size={13} /></IconBtn>
          </li>
        ))}
        {!scene.sources.length && <li className="px-3 py-6 text-center text-caption text-text-tertiary">소스가 없습니다</li>}
      </ul>
      {selected && <SourceSettings src={selected} />}
    </div>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button aria-label={label} title={label} disabled={disabled} onClick={onClick} className="w-6 h-6 shrink-0 rounded-control flex items-center justify-center text-text-tertiary hover:text-text hover:bg-surface disabled:opacity-30">
      {children}
    </button>
  );
}

/** 선택한 소스 설정. 투네이션 위젯은 크리에이터 페이지 위젯 설정 화면(목업: 저장은 서버 API가 열리면 연결) */
function SourceSettings({ src }: { src: StudioSource }) {
  const o = src.options ?? {};
  const set = (k: string, v: string | number | boolean) => updateSource(src.id, { options: { ...o, [k]: v } });
  const field = `${fieldClass} w-full h-[30px]`;
  const row = 'grid grid-cols-[96px_1fr] items-center gap-2 text-caption';
  const num = (k: string, min: number, max: number, step = 1, unit = '') => (
    <div className={row}>
      <span className="text-text-secondary">{LABELS[k] ?? k}</span>
      <div className="flex items-center gap-2">
        <input type="range" min={min} max={max} step={step} value={Number(o[k] ?? min)} onChange={(e) => set(k, Number(e.target.value))} className="slider flex-1" style={{ '--fill': `${((Number(o[k] ?? min) - min) / (max - min)) * 100}%` } as React.CSSProperties} />
        <span className="w-[76px] shrink-0 text-right font-num whitespace-nowrap">{Number(o[k] ?? min).toLocaleString()}{unit}</span>
      </div>
    </div>
  );
  return (
    <div className="flex-1 min-h-0 overflow-auto border-t border-line p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <input aria-label="소스 이름" value={src.name} onChange={(e) => updateSource(src.id, { name: e.target.value })} className={`${fieldClass} h-[30px] flex-1 font-semibold`} />
      </div>
      {KIND_META[src.kind].toonation && (
        <p className="rounded-control bg-brand-tint border border-brand-tint-line px-2.5 py-1.5 text-micro text-text-secondary leading-relaxed">
          로그인한 계정의 위젯이 자동으로 연결됩니다(URL 입력 없음). 설정을 바꾸면 미리보기에 바로 반영되고, <b>크리에이터 페이지 저장은 위젯 설정 서버 API가 열리면 연결</b>됩니다.
        </p>
      )}
      {src.kind === 'toonAlert' && (
        <>
          {num('duration', 2, 15, 1, '초')}
          <Select label="등장 효과" value={String(o.effect)} options={[['bounce', '통통'], ['fade', '페이드'], ['slide', '슬라이드'], ['zoom', '확대']]} onChange={(v) => set('effect', v)} />
          {num('fontSize', 16, 48, 1, 'px')}
          {num('minAmount', 0, 50000, 1000, '캐시')}
          <ToggleRow label="TTS 읽기" on={!!o.tts} onChange={(v) => set('tts', v)} />
        </>
      )}
      {src.kind === 'toonChat' && (
        <>
          <Select label="테마" value={String(o.theme)} options={[['basic', '기본'], ['bubble', '말풍선'], ['neon', '네온'], ['minimal', '미니멀']]} onChange={(v) => set('theme', v)} />
          {num('fontSize', 12, 36, 1, 'px')}
          {num('lines', 4, 30, 1, '줄')}
          <ToggleRow label="봇 숨기기" on={!!o.hideBots} onChange={(v) => set('hideBots', v)} />
        </>
      )}
      {src.kind === 'toonGoal' && (
        <>
          <div className={row}>
            <span className="text-text-secondary">제목</span>
            <input value={String(o.title ?? '')} onChange={(e) => set('title', e.target.value)} className={field} />
          </div>
          {num('target', 10000, 2000000, 10000, '')}
          {num('current', 0, 2000000, 1000, '')}
        </>
      )}
      {src.kind === 'toonCrew' && num('rows', 3, 10, 1, '명')}
      {src.kind === 'text' && (
        <div className={row}>
          <span className="text-text-secondary">문구</span>
          <input value={String(o.text ?? '')} onChange={(e) => set('text', e.target.value)} className={field} />
        </div>
      )}
      {['game', 'display', 'window', 'webcam'].includes(src.kind) && (
        <Select
          label={src.kind === 'webcam' ? '장치' : '대상'}
          value="0"
          options={src.kind === 'webcam' ? [['0', 'Logitech C920 (목업)']] : src.kind === 'game' ? [['0', 'League of Legends (목업)']] : [['0', '주 모니터 (목업)']]}
          onChange={() => undefined}
        />
      )}
      <div className="text-micro text-text-tertiary font-num">위치 {Math.round(src.x * 1920)}, {Math.round(src.y * 1080)} · 크기 {Math.round(src.w * 1920)}×{Math.round(src.h * 1080)}</div>
      {KIND_META[src.kind].toonation && <Btn size="sm" className="w-full" disabled title="위젯 설정 서버 API가 열리면 연결됩니다">크리에이터 페이지에 저장 (준비 중)</Btn>}
    </div>
  );
}

const LABELS: Record<string, string> = { duration: '표시 시간', fontSize: '글자 크기', minAmount: '최소 금액', lines: '표시 줄 수', target: '목표 금액', current: '현재 금액', rows: '표시 인원' };

function Select({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <label className="grid grid-cols-[96px_1fr] items-center gap-2 text-caption">
      <span className="text-text-secondary">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={`${fieldClass} h-[30px]`}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

function ToggleRow({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="grid grid-cols-[96px_1fr] items-center gap-2 text-caption">
      <span className="text-text-secondary">{label}</span>
      <Toggle size="sm" on={on} onChange={onChange} label={label} />
    </div>
  );
}

// ------------------------------------------------------------------ 오디오 믹서

function Mixer() {
  const mixer = useStore(studioStore, (s) => s.mixer);
  const live = useStore(studioStore, (s) => s.live.state === 'live');
  const [level, setLevel] = useState({ mic: 0, desktop: 0 });
  useEffect(() => {
    const t = setInterval(() => setLevel({ mic: Math.random() * 0.8, desktop: 0.25 + Math.random() * 0.4 }), 120);
    return () => clearInterval(t);
  }, []);
  const ch = (key: 'mic' | 'desktop', label: string) => {
    const c = mixer[key];
    const lv = c.muted ? 0 : level[key] * (c.volume / 100);
    return (
      <div className="flex-1 min-w-0 flex items-center gap-2">
        <button aria-label={c.muted ? `${label} 켜기` : `${label} 끄기`} onClick={() => studioStore.set({ mixer: { ...mixer, [key]: { ...c, muted: !c.muted } } })} className={`w-8 h-8 shrink-0 rounded-control flex items-center justify-center ${c.muted ? 'bg-danger/15 text-danger' : 'text-text-secondary hover:text-text hover:bg-surface-raised'}`}>
          {key === 'mic' ? c.muted ? <MicOff size={15} /> : <Mic size={15} /> : c.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex justify-between text-micro text-text-secondary"><span>{label}</span><span className="font-num">{c.volume}%</span></div>
          <div className="h-1.5 mt-0.5 rounded-pill bg-surface-sunken overflow-hidden">
            <div className="h-full bg-[linear-gradient(90deg,#22c55e,#eab308_75%,#ef4444)] transition-[width] duration-100" style={{ width: `${lv * 100}%` }} />
          </div>
          <input aria-label={`${label} 볼륨`} type="range" min={0} max={100} value={c.volume} onChange={(e) => studioStore.set({ mixer: { ...mixer, [key]: { ...c, volume: Number(e.target.value) } } })} className="slider w-full" style={{ '--fill': `${c.volume}%` } as React.CSSProperties} />
        </div>
      </div>
    );
  };
  return (
    <div className="shrink-0 rounded-card bg-surface border border-line px-3 py-2 flex items-center gap-4">
      <span className="text-caption font-semibold text-text-secondary shrink-0">오디오</span>
      {ch('mic', '마이크')}
      {ch('desktop', '데스크톱 소리')}
      {!live && <span className="hidden lg:block text-micro text-text-tertiary shrink-0">레벨 미터는 목업입니다</span>}
    </div>
  );
}

// ------------------------------------------------------------------ AI 에이전트

function AgentPanel({ onOpenStream }: { onOpenStream: () => void }) {
  const messages = useStore(studioStore, (s) => s.agent);
  const busy = useStore(studioStore, (s) => s.agentBusy);
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, busy]);
  const send = (t: string) => {
    runAgent(t);
    setText('');
  };
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex-1 overflow-auto p-3 space-y-2.5">
        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="ml-8 rounded-card rounded-tr-sm bg-brand text-text-on-brand px-3 py-2 text-body">{m.text}</div>
          ) : (
            <div key={m.id} className="mr-4 space-y-2">
              <div className="flex gap-2">
                <span className="w-6 h-6 shrink-0 rounded-pill bg-brand-tint text-link flex items-center justify-center"><Sparkles size={13} /></span>
                <p className="text-body text-text leading-relaxed">{m.text}</p>
              </div>
              {m.plan && (
                <div className="ml-8 rounded-card border border-line bg-surface-raised p-2.5 space-y-2">
                  <div className="text-caption font-bold text-text">{m.plan.title}</div>
                  <ul className="space-y-1">
                    {m.plan.steps.map((s) => <li key={s} className="text-caption text-text-secondary flex gap-1.5"><span className="text-link">+</span>{s}</li>)}
                  </ul>
                  {m.plan.status === 'pending' ? (
                    <div className="flex gap-1.5">
                      <Btn size="sm" className={m.plan.risk === 'confirm' ? '!bg-danger' : ''} onClick={() => applyPlan(m.id)}>{m.plan.risk === 'confirm' ? '확인하고 실행' : '적용'}</Btn>
                      <Btn size="sm" variant="secondary" onClick={() => cancelPlan(m.id)}>취소</Btn>
                    </div>
                  ) : (
                    <div className={`text-micro font-semibold ${m.plan.status === 'applied' ? 'text-live' : 'text-text-tertiary'}`}>{m.plan.status === 'applied' ? '✓ 적용됨' : '취소됨'}</div>
                  )}
                </div>
              )}
              {m.checks && (
                <ul className="ml-8 rounded-card border border-line bg-surface-raised divide-y divide-line-subtle">
                  {m.checks.map((c) => (
                    <li key={c.id} className="flex items-center gap-2 px-2.5 py-2">
                      {c.ok ? <CheckCircle2 size={15} className="text-live shrink-0" /> : <TriangleAlert size={15} className="text-warning shrink-0" />}
                      <div className="flex-1 min-w-0">
                        <div className="text-caption font-semibold text-text">{c.label}</div>
                        <div className="text-micro text-text-secondary truncate">{c.detail}</div>
                      </div>
                      {!c.ok && c.fix && <Btn size="sm" variant="secondary" onClick={() => fixCheck(c.fix!, onOpenStream)}>고치기</Btn>}
                    </li>
                  ))}
                </ul>
              )}
              {m.undoable && (
                <button onClick={() => undo(m.id)} className="ml-8 inline-flex items-center gap-1 text-micro font-semibold text-text-secondary hover:text-text"><Undo2 size={12} /> 되돌리기</button>
              )}
            </div>
          ),
        )}
        {busy && <div className="ml-8 text-caption text-text-tertiary animate-pulse">생각하는 중…</div>}
        <div ref={end} />
      </div>
      <div className="shrink-0 border-t border-line p-2.5 space-y-2">
        <div className="flex flex-wrap gap-1">
          {EXAMPLES.map((e) => (
            <button key={e} onClick={() => send(e)} className="h-6 px-2 rounded-pill border border-line-strong text-micro text-text-secondary hover:text-text hover:bg-surface-raised">{e}</button>
          ))}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="flex gap-1.5">
          <input aria-label="에이전트에게 말하기" value={text} onChange={(e) => setText(e.target.value)} placeholder="예: 롤 방송 장면 만들어 줘" className={`${fieldClass} flex-1 h-[34px]`} />
          <Btn type="submit" aria-label="보내기" disabled={!text.trim() || busy}><Send size={14} /></Btn>
        </form>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 유튜브 송출 설정

function StreamSettingsModal({ onClose }: { onClose: () => void }) {
  const saved = useStore(studioStore, (s) => s.stream);
  const [f, setF] = useState<StreamSettings>(saved);
  const [showKey, setShowKey] = useState(false);
  const set = <K extends keyof StreamSettings>(k: K, v: StreamSettings[K]) => setF((x) => ({ ...x, [k]: v }));
  const field = `${fieldClass} w-full h-[34px]`;
  const label = 'text-caption font-semibold text-text-secondary';
  const save = () => {
    studioStore.set({ stream: f });
    onClose();
  };
  return (
    <Modal
      title="송출 설정 · YouTube"
      onClose={onClose}
      width="max-w-lg"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>취소</Btn>
          <Btn onClick={save}>저장</Btn>
        </>
      }
    >
      <div className="p-5 space-y-4 text-body overflow-auto">
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              ['account', '유튜브 계정 연결'],
              ['key', '스트림 키 입력'],
            ] as const
          ).map(([m, l]) => (
            <button key={m} onClick={() => set('method', m)} className={`h-10 rounded-control border font-semibold ${f.method === m ? 'border-live bg-brand-tint text-text' : 'border-line-strong text-text-secondary hover:text-text'}`}>{l}</button>
          ))}
        </div>
        {f.method === 'account' ? (
          <div className="space-y-2">
            <p className="text-caption text-text-secondary">유튜브 계정으로 로그인하면 방송을 만들고, 제목·공개 범위를 리모컨에서 정할 수 있습니다. (목업: 실제 로그인 없이 연결된 것처럼 표시)</p>
            {f.channel ? (
              <div className="flex items-center justify-between rounded-control border border-line px-3 h-10">
                <span className="font-semibold">{f.channel}</span>
                <button className="text-caption text-text-secondary hover:underline" onClick={() => set('channel', '')}>연결 해제</button>
              </div>
            ) : (
              <Btn variant="secondary" className="w-full" onClick={() => set('channel', '내 유튜브 채널 (목업)')}>유튜브 계정 연결</Btn>
            )}
            <label className="block space-y-1"><span className={label}>방송 제목</span><input className={field} value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="오늘의 방송" /></label>
            <label className="block space-y-1">
              <span className={label}>공개 범위</span>
              <select className={field} value={f.privacy} onChange={(e) => set('privacy', e.target.value as StreamSettings['privacy'])}>
                <option value="public">공개</option>
                <option value="unlisted">일부 공개</option>
                <option value="private">비공개</option>
              </select>
            </label>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-caption text-text-secondary">유튜브 스튜디오 &gt; 라이브 스트리밍 &gt; 스트림 키를 복사해 넣으세요. 키는 이 PC에만 저장합니다.</p>
            <label className="block space-y-1">
              <span className={label}>서버</span>
              <select className={field} value={f.server} onChange={(e) => set('server', e.target.value)}>
                <option value="rtmp://a.rtmp.youtube.com/live2">기본 (rtmp://a.rtmp.youtube.com/live2)</option>
                <option value="rtmp://b.rtmp.youtube.com/live2?backup=1">백업 (rtmp://b.rtmp.youtube.com/live2)</option>
                <option value="rtmps://a.rtmps.youtube.com:443/live2">보안 RTMPS</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className={label}>스트림 키</span>
              <div className="flex gap-1.5">
                <input className={`${field} flex-1`} type={showKey ? 'text' : 'password'} autoComplete="off" value={f.key} onChange={(e) => set('key', e.target.value)} placeholder="xxxx-xxxx-xxxx-xxxx-xxxx" />
                <Btn variant="secondary" onClick={() => setShowKey((v) => !v)}>{showKey ? '숨기기' : '보기'}</Btn>
              </div>
            </label>
          </div>
        )}
        <div className="pt-3 border-t border-line space-y-2">
          <div className="text-caption font-semibold text-text">출력 설정</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1"><span className={label}>해상도</span>
              <select className={field} value={f.resolution} onChange={(e) => set('resolution', e.target.value as StreamSettings['resolution'])}>
                <option value="1920x1080">1920×1080</option>
                <option value="1280x720">1280×720</option>
              </select>
            </label>
            <label className="space-y-1"><span className={label}>프레임</span>
              <select className={field} value={f.fps} onChange={(e) => set('fps', Number(e.target.value) as 30 | 60)}>
                <option value={60}>60fps</option>
                <option value={30}>30fps</option>
              </select>
            </label>
            <label className="space-y-1"><span className={label}>인코더</span>
              <select className={field} value={f.encoder} onChange={(e) => set('encoder', e.target.value as StreamSettings['encoder'])}>
                <option value="nvenc">NVIDIA NVENC (하드웨어)</option>
                <option value="qsv">Intel QuickSync (하드웨어)</option>
                <option value="amf">AMD AMF (하드웨어)</option>
                <option value="x264">x264 (CPU)</option>
              </select>
            </label>
            <label className="space-y-1"><span className={label}>비트레이트 (kbps)</span>
              <input className={field} type="number" min={1000} max={51000} step={500} value={f.bitrate} onChange={(e) => set('bitrate', Number(e.target.value))} />
            </label>
          </div>
          <p className="text-micro text-text-tertiary">유튜브 권장: 1080p60 = 9,000kbps 안팎, 720p60 = 6,000kbps 안팎. AI 에이전트의 [방송 전 점검]이 값을 확인합니다.</p>
        </div>
      </div>
    </Modal>
  );
}
