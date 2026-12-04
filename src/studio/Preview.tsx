import { Gamepad2, Image as ImageIcon, AppWindow, Plus, Sparkles, SquareArrowOutUpRight, Video } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { capsStore, engine } from './engineClient';
import { StreamVideo, getScreenStream } from './media';
import { useData } from '../lib/hooks';
import symbol64 from '../assets/brand/toonation-symbol-64.png';
import { useStore } from '../state/store';
import { focusAgent } from './agent';
import { SBtn } from './parts';
import { activeScene, setHighlight, studioStore, updateSource, type StudioSource } from './studioStore';

/**
 * 방송 미리보기 (목업): 방송에 나가는 16:9 화면에 장면의 소스를 아래 레이어부터 그린다.
 * 소스를 누르면 선택(brand-bi 테두리 + 손잡이 + 이름표), 끌면 이동, 오른쪽 아래 손잡이로 크기 조절.
 * 편집용 표시(해상도·LIVE·에이전트 안내)는 어두운 반투명 칩으로만 얹는다. 미리보기는 테마와 상관없이 어두운 방송 화면이다.
 */
export function Preview() {
  const scene = useStore(studioStore, (s) => activeScene(s));
  const selected = useStore(studioStore, (s) => s.selectedSourceId);
  const highlight = useStore(studioStore, (s) => (s.highlight?.sceneId === s.activeSceneId ? s.highlight : null));
  const isLive = useStore(studioStore, (s) => s.live.state === 'live');
  const res = useStore(studioStore, (s) => `${s.stream.resolution.replace('x', '×')} · ${s.stream.fps}fps`);
  const ref = useRef<HTMLDivElement>(null);

  const startDrag = (e: React.PointerEvent, src: StudioSource, mode: 'move' | 'resize') => {
    e.stopPropagation();
    studioStore.set((s) => ({ selectedSourceId: src.id, sourceView: s.sourceView === 'settings' ? 'settings' : 'list' }));
    if (highlight && !highlight.sourceIds.includes(src.id)) setHighlight(null);
    if (src.locked || !ref.current) return;
    const box = ref.current.getBoundingClientRect();
    const sx = e.clientX;
    const sy = e.clientY;
    const start = { ...src };
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / box.width;
      const dy = (ev.clientY - sy) / box.height;
      if (mode === 'move') updateSource(src.id, { x: clamp(start.x + dx, -0.5, 1), y: clamp(start.y + dy, -0.5, 1) });
      else updateSource(src.id, { w: clamp(start.w + dx, 0.05, 1.5), h: clamp(start.h + dy, 0.05, 1.5) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const sel = scene.sources.find((x) => x.id === selected && x.visible);
  return (
    <div
      ref={ref}
      data-testid="studio-preview"
      onPointerDown={() => studioStore.set({ selectedSourceId: null })}
      className="relative w-full h-full rounded-card bg-stage overflow-hidden select-none"
      style={{ containerType: 'size' }}
    >
      {[...scene.sources].reverse().map((src) =>
        src.visible ? (
          <div
            key={src.id}
            onPointerDown={(e) => startDrag(e, src, 'move')}
            className={`absolute ${src.locked ? '' : 'cursor-move'} ${highlight?.sourceIds.includes(src.id) ? 'outline-2 outline-dashed outline-offset-[3px] outline-brand-bi' : ''}`}
            style={{ left: `${src.x * 100}%`, top: `${src.y * 100}%`, width: `${src.w * 100}%`, height: `${src.h * 100}%` }}
          >
            <PreviewSource src={src} />
          </div>
        ) : null,
      )}

      {/* 선택 표시: 맨 위에 따로 그려 다른 소스에 가리지 않게 */}
      {sel && (
        <div className="absolute pointer-events-none border-2 border-brand-bi" style={{ left: `${sel.x * 100}%`, top: `${sel.y * 100}%`, width: `${sel.w * 100}%`, height: `${sel.h * 100}%` }}>
          <span className="absolute -top-[22px] -left-0.5 h-5 px-2 rounded-t-[4px] bg-brand-bi text-black text-[11px] font-bold leading-5 whitespace-nowrap">
            {sel.name} · {Math.round(sel.w * 1920)}×{Math.round(sel.h * 1080)}
          </span>
          {!sel.locked && (
            <>
              {['-left-[5px] -top-[5px]', '-right-[5px] -top-[5px]', '-left-[5px] -bottom-[5px]'].map((c) => (
                <span key={c} className={`absolute ${c} w-2 h-2 bg-white border border-brand-bi`} />
              ))}
              <span
                aria-label="크기 조절"
                onPointerDown={(e) => startDrag(e, sel, 'resize')}
                className="pointer-events-auto absolute -right-[6px] -bottom-[6px] w-2.5 h-2.5 bg-white border border-brand-bi cursor-nwse-resize"
              />
            </>
          )}
        </div>
      )}

      {/* 테두리: 소스가 화면을 다 덮어도 보이게 맨 위에 (방송 중 2px danger-strong) */}
      <span aria-hidden className={`absolute inset-0 rounded-card pointer-events-none ${isLive ? 'ring-2 ring-inset ring-danger-strong' : 'ring-1 ring-inset ring-line'}`} />
      {/* 편집용 칩 */}
      <span className="absolute top-2.5 right-2.5 h-6 px-2 rounded-tag bg-black/70 text-white/85 text-[11px] font-num leading-6 pointer-events-none">{res}</span>
      {isLive && (
        <span className="absolute left-2.5 bottom-2.5 flex items-center gap-1.5 pointer-events-none">
          <span className="h-[22px] px-2 rounded-tag bg-danger-strong text-white text-[11px] font-extrabold leading-[22px] flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-pill bg-white" /> LIVE
          </span>
          <span className="h-[22px] px-2 rounded-tag bg-black/70 text-white text-[11px] font-semibold leading-[22px]">YouTube로 송출 중</span>
        </span>
      )}
      {highlight && (
        <span className="absolute bottom-3 left-1/2 -translate-x-1/2 h-7 px-3 rounded-pill bg-black/80 border border-brand-bi text-white text-caption font-semibold flex items-center gap-1.5 whitespace-nowrap pointer-events-none">
          <Sparkles size={13} className="text-brand-bi" /> 에이전트가 추가한 소스 {highlight.sourceIds.length}개 · 점선으로 표시
        </span>
      )}

      {scene.sources.length === 0 && <EmptyScene />}
    </div>
  );
}

function EmptyScene() {
  return (
    <div className="absolute inset-4 rounded-[8px] border border-dashed border-white/25 flex flex-col items-center justify-center text-center" onPointerDown={(e) => e.stopPropagation()}>
      <span className="w-[52px] h-[52px] rounded-card bg-white/10 flex items-center justify-center text-white/80">
        <SquareArrowOutUpRight size={22} />
      </span>
      <div className="mt-4 text-[18px] font-bold text-white">아직 소스가 없어요</div>
      <div className="mt-1 text-body text-white/70">소스를 추가하거나 AI 에이전트에게 장면 구성을 맡겨 보세요</div>
      <div className="mt-4 flex gap-2">
        <SBtn variant="primary" size="lg" onClick={() => studioStore.set({ panel: 'sources', sourceView: 'list', addMenuOpen: true })}>
          <Plus size={15} /> 소스 추가
        </SBtn>
        <SBtn variant="secondary" size="lg" onClick={focusAgent}>
          <Sparkles size={15} /> 에이전트에게 맡기기
        </SBtn>
      </div>
    </div>
  );
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** 설치형: 화면·게임·창 캡처는 실제 화면을 작게 받아 보여 준다 (방송 화면은 숨은 창이 따로 크게 받는다) */
function PreviewSource({ src }: { src: StudioSource }) {
  const screens = useStore(capsStore, (s) => s.caps?.screens);
  const id = String(src.options?.screenId ?? screens?.[0]?.id ?? '');
  const get = useCallback(() => getScreenStream(id, 960, 15), [id]);
  if (engine && id && (src.kind === 'display' || src.kind === 'game' || src.kind === 'window')) return <StreamVideo get={get} fallback={<SourceView src={src} />} />;
  return <SourceView src={src} />;
}

/** 크기에 맞춰 커지는 글자: 미리보기 높이 기준 (container query 단위) */
const cq = (px: number) => `${(px / 1080) * 100}cqh`;

function Label({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ fontSize: cq(22), left: cq(26), bottom: cq(26) }} className="absolute text-white/45 font-semibold">
      {children}
    </span>
  );
}

export function SourceView({ src }: { src: StudioSource }) {
  const o = src.options ?? {};
  switch (src.kind) {
    case 'game':
      return (
        <div className="relative w-full h-full bg-[radial-gradient(circle_at_50%_45%,#1d4a2b,#102a19_55%,#0b1d11)] flex items-center justify-center text-white/30">
          <Gamepad2 style={{ width: cq(110), height: cq(110) }} strokeWidth={1.5} />
        </div>
      );
    case 'display':
    case 'window':
      return (
        <div className="relative w-full h-full bg-[linear-gradient(160deg,#1d2638,#151b28)] flex items-center justify-center text-white/20">
          {src.kind === 'window' && <AppWindow style={{ width: cq(100), height: cq(100) }} strokeWidth={1.5} />}
          <Label>{src.kind === 'display' ? '화면 캡처 · 모니터 1' : '창 캡처 · Chrome'}</Label>
        </div>
      );
    case 'webcam':
      return (
        <div className="relative w-full h-full rounded-[1.4cqh] overflow-hidden bg-[#2b303d] flex items-center justify-center text-white/45">
          <Video style={{ width: cq(80), height: cq(80) }} strokeWidth={1.5} />
          {src.w > 0.3 && <Label>웹캠</Label>}
        </div>
      );
    case 'image':
      return (
        <div className="w-full h-full bg-[linear-gradient(135deg,#2a1e3a,#1b1530_60%,#14121f)] flex items-center justify-center text-white/25">
          <ImageIcon style={{ width: cq(90), height: cq(90) }} strokeWidth={1.5} />
        </div>
      );
    case 'text':
      return (
        <div style={{ fontSize: cq(44) }} className="w-full h-full flex items-center justify-center font-black text-white [text-shadow:0_2px_6px_rgba(0,0,0,.8)] text-center leading-tight">
          {String(o.text ?? '')}
        </div>
      );
    case 'toonAlert':
      return <AlertWidget fontSize={Number(o.fontSize ?? 28)} />;
    case 'toonChat':
      return <ChatWidget fontSize={Number(o.fontSize ?? 20)} lines={Number(o.lines ?? 12)} theme={String(o.theme ?? 'basic')} />;
    case 'toonGoal':
      return <GoalWidget title={String(o.title ?? '')} target={Number(o.target ?? 1)} current={Number(o.current ?? 0)} />;
    case 'toonCrew':
      return <CrewWidget rows={Number(o.rows ?? 5)} />;
    case 'toonVote':
      return <VoteWidget />;
  }
}

/** 투네이션 심볼: 공식 이미지 사용 (토큰 문서 §6 — 로고를 CSS로 그리지 않는다) */
function ToonMark({ size }: { size: string }) {
  return <img src={symbol64} alt="" style={{ height: size }} className="w-auto select-none" draggable={false} />;
}

/** 알림창: 리모컨에 들어온 최근 후원을 몇 초마다 번갈아 보여 준다 */
function AlertWidget({ fontSize }: { fontSize: number }) {
  const donations = useData((d) => d.donations);
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((v) => v + 1), 4000);
    return () => clearInterval(t);
  }, []);
  const d = donations.length ? donations[i % Math.min(donations.length, 8)] : null;
  return (
    <div key={i} className="pop w-full h-full rounded-[1.6cqh] bg-[#0d0f13]/95 border border-white/10 flex flex-col items-center justify-center text-center px-[4%]">
      <ToonMark size={cq(fontSize * 0.85)} />
      <div style={{ fontSize: cq(fontSize * 1.45) }} className="mt-[2%] font-black text-[#ffd84d] leading-tight truncate max-w-full">
        {d ? `${d.nickname}님 ${d.cash.toLocaleString()}캐시 후원!` : '치즈냥님 5,000캐시 후원!'}
      </div>
      <div style={{ fontSize: cq(fontSize * 0.9) }} className="mt-[1.5%] font-semibold text-white line-clamp-2">
        {d?.text ?? '방송 잘 보고 있어요!'}
      </div>
    </div>
  );
}

const CHAT_BG: Record<string, string> = { basic: 'bg-[#0d0f13]/90', bubble: 'bg-transparent', neon: 'bg-[#0b0820]/85', minimal: 'bg-transparent' };

function ChatWidget({ fontSize, lines, theme }: { fontSize: number; lines: number; theme: string }) {
  const chat = useData((d) => d.chat);
  const recent = chat.filter((m) => m.type === 'chat').slice(-lines);
  return (
    <div className={`w-full h-full flex flex-col justify-end gap-[1.2%] p-[6%] rounded-[1.6cqh] overflow-hidden ${CHAT_BG[theme] ?? CHAT_BG.basic}`}>
      {(recent.length ? recent : [{ id: 'x', user: { nickname: '시청자', color: '#7fd1ff' }, message: { text: '채팅이 여기에 보여요' } }]).map((m) => (
        <div key={m.id} style={{ fontSize: cq(fontSize * 1.15) }} className={`text-white leading-snug truncate ${theme === 'bubble' ? 'self-start px-[3%] rounded-full bg-black/60' : ''} ${theme === 'neon' ? '[text-shadow:0_0_6px_#b48cff]' : '[text-shadow:0_1px_2px_rgba(0,0,0,.9)]'}`}>
          <b style={{ color: m.user.color ?? '#9fd6ff' }}>{m.user.nickname}</b> {m.message.text}
        </div>
      ))}
    </div>
  );
}

function GoalWidget({ title, target, current }: { title: string; target: number; current: number }) {
  const pct = Math.min(100, Math.round((current / Math.max(1, target)) * 100));
  return (
    <div className="w-full h-full flex flex-col justify-center gap-[10%] px-[5%] rounded-[1.4cqh] bg-[#0d0f13]/90">
      <div style={{ fontSize: cq(20) }} className="flex justify-between text-white font-bold">
        <span className="truncate">{title}</span>
        <span className="font-num">{pct}%</span>
      </div>
      <div className="h-[16%] rounded-full bg-white/20 overflow-hidden">
        <div className="h-full bg-[#519cff]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function CrewWidget({ rows }: { rows: number }) {
  const members = useData((d) => d.crew.members);
  const top = [...members].sort((a, b) => b.score - a.score).slice(0, rows);
  return (
    <div className="w-full h-full p-[6%] rounded-[1.4cqh] bg-[#0d0f13]/90 flex flex-col gap-[4%]">
      <div style={{ fontSize: cq(22) }} className="text-[#ffd84d] font-black">크루 순위</div>
      {top.map((m, i) => (
        <div key={m.id} style={{ fontSize: cq(19) }} className="flex justify-between text-white font-semibold">
          <span className="truncate">
            {i + 1}. {m.name}
          </span>
          <span className="font-num">{m.score.toLocaleString()}</span>
        </div>
      ))}
      {!top.length && <div style={{ fontSize: cq(16) }} className="text-white/60">크루 정보가 없습니다</div>}
    </div>
  );
}

function VoteWidget() {
  const vote = useData((d) => d.vote);
  const items = vote.form?.items?.length ? vote.form.items : ['짜장면', '짬뽕'];
  return (
    <div className="w-full h-full p-[6%] rounded-[1.4cqh] bg-[#0d0f13]/90 flex flex-col gap-[5%]">
      <div style={{ fontSize: cq(22) }} className="text-white font-black truncate">{vote.form?.name || '투표'}</div>
      {items.slice(0, 4).map((it, i) => (
        <div key={it} className="relative h-[18%] rounded bg-white/15 overflow-hidden">
          <div className="absolute inset-y-0 left-0 bg-[#519cff]/70" style={{ width: `${[58, 42, 20, 10][i]}%` }} />
          <span style={{ fontSize: cq(17) }} className="relative px-[3%] text-white font-semibold leading-[1.9]">{it}</span>
        </div>
      ))}
    </div>
  );
}
