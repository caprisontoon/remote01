import { ChevronLeft, LoaderCircle, Monitor, Radio, ShieldCheck, SlidersHorizontal, Sparkles, Square, TriangleAlert } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { uiStore } from '../state/ui';
import { useData, useNow } from '../lib/hooks';
import { desktop } from '../platform';
import { WindowControls } from '../shell/TitleBar';
import { AgentPanel } from './AgentPanel';
import { AudioPanel, ScenesRow } from './BottomRow';
import { Preview } from './Preview';
import { SourcesPanel } from './SourcesPanel';
import { CloseLiveModal, StopModal, StreamSettingsModal } from './StreamModal';
import { QuickBar } from './QuickBar';
import { answerHello, publishLive, showRemote } from './studioWindow';
import { engine, initEngine } from './engineClient';
import { SBtn, Tag } from './parts';
import { DROPPED_WARN, checkList, focusAgent, runChecks, startStream } from './agent';
import { resLabel, streamReady, studioStore } from './studioStore';

/**
 * 방송 스튜디오 (목업) — 리모컨과 따로 띄우는 투네이션 전용 방송 프로그램 창.
 * 창 구조·퀵 제어: docs/studio/방송스튜디오-디자인-추가-20261203-1600.md
 *  - mode 'window': 별도 창(설치형 BrowserWindow / 웹 새 창). 상단 왼쪽 [리모컨 창 보기]
 *  - mode 'overlay': 새 창을 못 열었을 때(웹 팝업 차단) 리모컨 화면 위에 띄움. [‹ 리모컨]으로 돌아간다
 * 디자인: docs/studio/방송스튜디오-디자인-20261203-1530.md (미리보기가 주인공인 다크 스튜디오)
 *  - 왼쪽 위 미리보기(가장 큰 16:9), 아래 줄 장면 + 오디오, 오른쪽 360 패널 [소스 | AI 에이전트]
 *  - 빨강은 방송 상태에만, 투네이션 파랑은 투네이션 위젯·에이전트에, 주황은 확인이 필요함에
 * 실제 캡처·인코딩·송출은 다음 단계에서 OBS 엔진(별도 프로세스)으로 붙인다.
 */
export function StudioPage({ mode = 'window' }: { mode?: 'window' | 'overlay' }) {
  const [streamOpen, setStreamOpen] = useState(false);
  const [closeAsk, setCloseAsk] = useState(false);
  const engineError = useStore(studioStore, (s) => s.engineError);

  // 설치형: 실제 송출 엔진 연결 (인코더·화면 확인, 상태·수치 받기)
  useEffect(() => initEngine(), []);

  // 송출 상태를 리모컨 창에 알린다 (리모컨 [● LIVE 01:12:34 스튜디오] 버튼, 설치형 창 닫기 판단)
  useEffect(() => {
    let last = '';
    const pub = () => {
      const l = studioStore.get().live;
      const live = l.state === 'live' ? { state: l.state, since: l.since } : { state: l.state };
      const key = JSON.stringify(live);
      if (key !== last) {
        last = key;
        publishLive(live);
      }
    };
    pub();
    const off = studioStore.subscribe(pub);
    const offHello = answerHello(() => studioLiveOf());
    return () => {
      off();
      offHello();
      if (mode === 'overlay') return;
      publishLive({ state: 'off' });
    };
  }, []);

  // 창 닫기: 설치형은 메인 프로세스가 방송 중이면 확인을 요청, 웹은 브라우저 기본 확인
  useEffect(() => {
    if (mode !== 'window') return;
    document.title = '방송 스튜디오 · TOONA';
    const offAsk = desktop?.studio?.onConfirmClose(() => setCloseAsk(true));
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (desktop || studioStore.get().live.state === 'off') return;
      e.preventDefault();
    };
    const unload = () => !desktop && publishLive({ state: 'off' });
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('pagehide', unload);
    return () => {
      offAsk?.();
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('pagehide', unload);
    };
  }, []);
  const panel = useStore(studioStore, (s) => s.panel);
  const noticeCount = useStore(studioStore, (s) => (s.notice ? 1 : 0));

  // Ctrl+K: 어디서든 에이전트 부르기 (스튜디오가 열려 있을 때만)
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        focusAgent();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  return (
    <div className="fixed inset-0 z-[14000] flex flex-col bg-canvas text-text">
      <TopBar mode={mode} onOpenStream={() => setStreamOpen(true)} />
      {engineError && (
        <div role="alert" className="shrink-0 flex items-center gap-2 px-3 py-2 bg-danger-tint border-b border-danger-line text-caption text-danger-text">
          <TriangleAlert size={14} className="shrink-0" />
          <span className="flex-1 min-w-0">송출 오류 · {engineError}</span>
          <button className="shrink-0 font-semibold hover:underline" onClick={() => setStreamOpen(true)}>
            송출 설정
          </button>
          <button aria-label="닫기" className="shrink-0 w-6 h-6 flex items-center justify-center hover:bg-danger-line/40 rounded-tag" onClick={() => studioStore.set({ engineError: null })}>
            ✕
          </button>
        </div>
      )}
      <div className="flex-1 min-h-0 flex gap-2 p-2">
        <MainColumn />
        <aside className="w-[360px] shrink-0 flex flex-col rounded-card bg-surface border border-line overflow-hidden">
          <QuickBar />
          <div role="tablist" className="h-11 shrink-0 flex border-b border-line">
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
                className={`flex-1 flex items-center justify-center gap-1.5 text-body font-semibold border-b-2 -mb-px ${panel === id ? 'border-live text-text' : 'border-transparent text-text-secondary hover:text-text'}`}
              >
                {id === 'agent' && <Sparkles size={14} />} {label}
                {id === 'agent' && noticeCount > 0 && <span className="min-w-4 h-4 px-1 rounded-pill bg-warning text-text-on-warning text-[10px] font-bold leading-4 text-center">{noticeCount}</span>}
              </button>
            ))}
          </div>
          {panel === 'sources' ? <SourcesPanel /> : <AgentPanel onOpenStream={() => setStreamOpen(true)} />}
        </aside>
      </div>
      {streamOpen && <StreamSettingsModal onClose={() => setStreamOpen(false)} />}
      {closeAsk && <CloseLiveModal onClose={() => setCloseAsk(false)} />}
    </div>
  );
}

/** 하단 줄 최소 높이: 미리보기는 남은 폭과 (높이 − 이 값)에 맞는 가장 큰 16:9 */
const BOTTOM_MIN = 160;
const GAP = 8;

function MainColumn() {
  const ref = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const r = el.getBoundingClientRect();
      setH(Math.max(120, Math.min((r.width * 9) / 16, r.height - GAP - BOTTOM_MIN)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="flex-1 min-w-0 flex flex-col gap-2">
      {/* 남는 쪽은 stage 바탕으로 두고 가운데에 16:9 */}
      <div className="shrink-0 flex justify-center rounded-card bg-stage" style={{ height: h }}>
        <div className="h-full" style={{ aspectRatio: '16 / 9', maxWidth: '100%' }}>
          <Preview />
        </div>
      </div>
      <div className="flex-1 min-h-0 flex gap-2">
        <ScenesRow />
        <AudioPanel />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 상단 바

const hms = (sec: number) => [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map((n) => String(n).padStart(2, '0')).join(':');

const studioLiveOf = () => {
  const l = studioStore.get().live;
  return l.state === 'live' ? { state: l.state, since: l.since } : { state: l.state };
};

function TopBar({ mode, onOpenStream }: { mode: 'window' | 'overlay'; onOpenStream: () => void }) {
  const live = useStore(studioStore, (s) => s.live);
  const stats = useStore(studioStore, (s) => s.stats);
  const stream = useStore(studioStore, (s) => s.stream);
  // 점검을 한 번 한 뒤로는 지금 상태 기준 경고 수 (고치면 바로 줄어든다)
  const ran = useStore(studioStore, (s) => s.checksRun);
  const paused = useData((d) => d.paused.alert);
  const usage = useData((d) => d.usageMaster);
  const studio = useStore(studioStore, (s) => s);
  const warn = ran ? checkList(studio, { paused: { alert: paused }, usageMaster: usage }).filter((c) => !c.ok).length : 0;
  // 에이전트가 점검 결과를 보여 주는 동안 [방송 전 점검]은 눌린 상태
  const showingChecks = useStore(studioStore, (s) => s.panel === 'agent' && !!s.agent[s.agent.length - 1]?.checks);
  const now = useNow();
  const [confirmStop, setConfirmStop] = useState(false);
  const ready = streamReady(stream);
  const elapsed = live.state === 'live' ? hms(Math.max(0, Math.floor((now - live.since) / 1000))) : '00:00:00';
  const start = () => (ready ? startStream() : onOpenStream());

  return (
    <header className={`shrink-0 h-12 flex items-center gap-2 pl-3 pr-2 bg-surface border-b border-line ${desktop ? 'app-drag' : ''}`}>
      {mode === 'overlay' && (
        <>
          <button onClick={() => uiStore.set({ studioOpen: false })} className="app-no-drag h-8 pl-1 pr-2 rounded-control flex items-center gap-0.5 text-body font-semibold text-text-secondary hover:text-text hover:bg-surface-raised">
            <ChevronLeft size={16} /> 리모컨
          </button>
          <span className="w-px h-5 bg-line mx-1" />
        </>
      )}
      <span className="w-6 h-6 rounded-control bg-brand-tint text-link flex items-center justify-center">
        <Radio size={14} />
      </span>
      <span className="text-title-widget whitespace-nowrap">방송 스튜디오</span>
      {!engine && <Tag tone="muted">목업</Tag>}
      {mode === 'window' && (
        <>
          <span className="w-px h-5 bg-line mx-1" />
          <button onClick={() => showRemote()} className="app-no-drag h-8 px-2 rounded-control flex items-center gap-1.5 text-caption font-semibold text-text-secondary whitespace-nowrap hover:text-text hover:bg-surface-raised">
            <Monitor size={14} /> 리모컨 창 보기
          </button>
        </>
      )}

      <div className="flex-1 min-w-0 flex justify-center">
        {live.state === 'live' ? (
          <div className="app-no-drag flex items-center gap-2.5 min-w-0">
            <span className="h-[26px] px-2.5 rounded-control bg-danger-strong text-white text-caption font-extrabold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-pill bg-white" /> LIVE
            </span>
            <span className="text-[14px] font-num font-semibold">{elapsed}</span>
            <span className="h-[30px] px-3 rounded-[15px] bg-surface-raised border border-line hidden lg:flex items-center gap-3 text-caption font-num font-semibold text-text-secondary whitespace-nowrap">
              <span>{stats.kbps.toLocaleString()} kbps</span>
              <span>{stats.fps} fps</span>
              {stats.encoder ? <span>{stats.encoder}</span> : <span>CPU {stats.cpu}%</span>}
              {stats.dropped >= DROPPED_WARN ? (
                <span className="flex items-center gap-1 text-warning-text">
                  <TriangleAlert size={13} /> 끊긴 프레임 {stats.dropped}
                </span>
              ) : (
                <span>끊긴 프레임 {stats.dropped}</span>
              )}
            </span>
          </div>
        ) : (
          <span className="h-[30px] px-3.5 rounded-[15px] bg-surface-raised border border-line flex items-center gap-2 text-caption whitespace-nowrap min-w-0">
            <span className={`w-2 h-2 rounded-pill ${live.state === 'off' ? 'bg-text-tertiary' : 'bg-warning blink'}`} />
            <b className="font-semibold text-text">{live.state === 'starting' ? '연결 중' : live.state === 'stopping' ? '종료 중' : '오프라인'}</b>
            {ready ? (
              <span className="text-text-secondary truncate hidden md:inline">
                YouTube · {resLabel(stream)} {stream.fps}fps · {stream.bitrate.toLocaleString()}kbps
              </span>
            ) : (
              <button onClick={onOpenStream} className="app-no-drag flex items-center gap-1 text-warning-text font-semibold hover:underline">
                <TriangleAlert size={13} /> 송출 설정이 필요해요
              </button>
            )}
          </span>
        )}
      </div>

      <div className="app-no-drag flex items-center gap-1.5">
        <SBtn variant="secondary" onClick={runChecks} aria-pressed={showingChecks} className={showingChecks ? '!bg-brand-tint !text-link !border-brand-tint-line' : ''}>
          <ShieldCheck size={15} /> 방송 전 점검
          {warn > 0 && <span className="min-w-[18px] h-[18px] px-1 rounded-pill bg-warning text-text-on-warning text-[10px] font-bold leading-[18px] text-center">{warn}</span>}
        </SBtn>
        <SBtn variant="secondary" onClick={onOpenStream}>
          <SlidersHorizontal size={15} /> 송출 설정
        </SBtn>
        {live.state === 'off' && (
          <SBtn variant="live" onClick={start}>
            <span className="w-2 h-2 rounded-pill bg-white" /> 방송 시작
          </SBtn>
        )}
        {live.state === 'starting' && (
          <SBtn variant="live" disabled className="!opacity-50">
            <LoaderCircle size={14} className="animate-spin" /> 연결 중…
          </SBtn>
        )}
        {live.state === 'live' && (
          <SBtn variant="stop" onClick={() => setConfirmStop(true)}>
            <Square size={11} fill="currentColor" /> 방송 종료
          </SBtn>
        )}
        {live.state === 'stopping' && (
          <SBtn variant="stop" disabled>
            <LoaderCircle size={14} className="animate-spin" /> 종료 중…
          </SBtn>
        )}
      </div>
      {desktop && <span className="w-px h-5 bg-line mx-1" />}
      <WindowControls />
      {confirmStop && <StopModal elapsed={elapsed} onClose={() => setConfirmStop(false)} />}
    </header>
  );
}
