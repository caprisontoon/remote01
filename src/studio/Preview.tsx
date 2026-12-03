import { Camera, Gamepad2, Image as ImageIcon, Monitor, AppWindow } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useData } from '../lib/hooks';
import { useStore } from '../state/store';
import { activeScene, studioStore, updateSource, type StudioSource } from './studioStore';

/**
 * 방송 미리보기 (목업): 16:9 화면에 장면의 소스를 아래 레이어부터 그린다.
 * 소스를 누르면 선택, 끌면 이동, 오른쪽 아래 모서리를 끌면 크기 조절.
 * 투네이션 위젯은 리모컨의 실제(또는 목업) 데이터로 움직인다.
 */
export function Preview() {
  const scene = useStore(studioStore, (s) => activeScene(s));
  const selected = useStore(studioStore, (s) => s.selectedSourceId);
  const ref = useRef<HTMLDivElement>(null);

  const startDrag = (e: React.PointerEvent, src: StudioSource, mode: 'move' | 'resize') => {
    e.stopPropagation();
    studioStore.set({ selectedSourceId: src.id });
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

  return (
    <div className="w-full h-full flex items-center justify-center bg-black/40 rounded-card overflow-hidden" onPointerDown={() => studioStore.set({ selectedSourceId: null })}>
      <div ref={ref} className="relative aspect-video max-h-full max-w-full w-full bg-[#0b0d12] overflow-hidden select-none" style={{ containerType: 'size' }}>
        {[...scene.sources].reverse().map((src) =>
          src.visible ? (
            <div
              key={src.id}
              onPointerDown={(e) => startDrag(e, src, 'move')}
              className={`absolute ${src.locked ? '' : 'cursor-move'} ${selected === src.id ? 'outline outline-2 outline-[#ff3b30]' : 'hover:outline hover:outline-1 hover:outline-white/40'}`}
              style={{ left: `${src.x * 100}%`, top: `${src.y * 100}%`, width: `${src.w * 100}%`, height: `${src.h * 100}%` }}
            >
              <SourceView src={src} />
              {selected === src.id && !src.locked && (
                <span onPointerDown={(e) => startDrag(e, src, 'resize')} className="absolute -right-1.5 -bottom-1.5 w-3 h-3 bg-[#ff3b30] border border-white cursor-nwse-resize" />
              )}
            </div>
          ) : null,
        )}
        {scene.sources.length === 0 && <div className="absolute inset-0 flex items-center justify-center text-white/40 text-sm">소스를 추가하거나 AI 에이전트에게 장면 구성을 맡겨 보세요</div>}
      </div>
    </div>
  );
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** 크기에 맞춰 커지는 글자: 미리보기 높이 기준 (container query 단위) */
const cq = (px: number) => `${(px / 1080) * 100}cqh`;

function SourceView({ src }: { src: StudioSource }) {
  const o = src.options ?? {};
  switch (src.kind) {
    case 'game':
      return (
        <div className="w-full h-full bg-[radial-gradient(circle_at_30%_40%,#2a6b3a,#0f2d18_60%,#081a0e)] flex items-end justify-between p-[2%] text-white/70">
          <Gamepad2 style={{ width: cq(80), height: cq(80) }} className="opacity-30 absolute inset-0 m-auto" />
          <span style={{ fontSize: cq(26) }} className="font-bold">게임 캡처 (목업)</span>
          <span style={{ fontSize: cq(24) }} className="font-mono">K/D/A 4/1/7</span>
        </div>
      );
    case 'display':
    case 'window':
      return (
        <div className="w-full h-full bg-[linear-gradient(135deg,#1e2a44,#121826)] flex items-center justify-center text-white/40">
          {src.kind === 'display' ? <Monitor style={{ width: cq(90), height: cq(90) }} /> : <AppWindow style={{ width: cq(90), height: cq(90) }} />}
          <span style={{ fontSize: cq(28) }} className="ml-[1%]">{src.kind === 'display' ? '화면 캡처 (목업)' : '창 캡처 (목업)'}</span>
        </div>
      );
    case 'webcam':
      return (
        <div className="w-full h-full rounded-[3%] overflow-hidden bg-[linear-gradient(160deg,#5b4b8a,#2b2140)] flex items-center justify-center text-white/60 border border-white/20">
          <Camera style={{ width: cq(70), height: cq(70) }} />
        </div>
      );
    case 'image':
      return (
        <div className="w-full h-full bg-[linear-gradient(120deg,#ff7a59,#ffb347,#4fc3f7)] flex items-center justify-center text-white/80">
          <ImageIcon style={{ width: cq(80), height: cq(80) }} />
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
      return <ChatWidget fontSize={Number(o.fontSize ?? 20)} lines={Number(o.lines ?? 12)} />;
    case 'toonGoal':
      return <GoalWidget title={String(o.title ?? '')} target={Number(o.target ?? 1)} current={Number(o.current ?? 0)} />;
    case 'toonCrew':
      return <CrewWidget rows={Number(o.rows ?? 5)} />;
    case 'toonVote':
      return <VoteWidget />;
  }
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
    <div key={i} className="pop w-full h-full flex flex-col items-center justify-center text-center">
      <div style={{ fontSize: cq(fontSize * 3.2) }} className="leading-none">🎉</div>
      <div style={{ fontSize: cq(fontSize * 1.1) }} className="mt-[2%] font-black text-[#ffd84d] [text-shadow:0_2px_4px_rgba(0,0,0,.9)]">
        {d ? `${d.nickname}님 ${d.cash.toLocaleString()}캐시 후원!` : '치즈냥님 5,000캐시 후원!'}
      </div>
      <div style={{ fontSize: cq(fontSize * 0.8) }} className="mt-[1%] font-bold text-white [text-shadow:0_2px_4px_rgba(0,0,0,.9)] line-clamp-2">
        {d?.text ?? '방송 잘 보고 있어요!'}
      </div>
    </div>
  );
}

function ChatWidget({ fontSize, lines }: { fontSize: number; lines: number }) {
  const chat = useData((d) => d.chat);
  const recent = chat.filter((m) => m.type === 'chat').slice(-lines);
  return (
    <div className="w-full h-full flex flex-col justify-end gap-[1.5%] p-[4%] bg-black/35 rounded-[4%] overflow-hidden">
      {(recent.length ? recent : [{ id: 'x', user: { nickname: '시청자', color: '#7fd1ff' }, message: { text: '채팅이 여기에 보여요' } }]).map((m) => (
        <div key={m.id} style={{ fontSize: cq(fontSize) }} className="text-white leading-snug [text-shadow:0_1px_2px_rgba(0,0,0,.9)] truncate">
          <b style={{ color: m.user.color ?? '#9fd6ff' }}>{m.user.nickname}</b> {m.message.text}
        </div>
      ))}
    </div>
  );
}

function GoalWidget({ title, target, current }: { title: string; target: number; current: number }) {
  const pct = Math.min(100, Math.round((current / Math.max(1, target)) * 100));
  return (
    <div className="w-full h-full flex flex-col justify-center gap-[6%] px-[3%] bg-black/45 rounded-[10cqh]">
      <div style={{ fontSize: cq(20) }} className="flex justify-between text-white font-bold">
        <span className="truncate">{title}</span>
        <span>{pct}%</span>
      </div>
      <div className="h-[28%] rounded-full bg-white/20 overflow-hidden">
        <div className="h-full bg-[linear-gradient(90deg,#1b64da,#7fb2ff)]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function CrewWidget({ rows }: { rows: number }) {
  const members = useData((d) => d.crew.members);
  const top = [...members].sort((a, b) => b.score - a.score).slice(0, rows);
  return (
    <div className="w-full h-full p-[5%] bg-black/50 rounded-[4%] flex flex-col gap-[3%]">
      <div style={{ fontSize: cq(20) }} className="text-[#ffd84d] font-black">크루 순위</div>
      {top.map((m, i) => (
        <div key={m.id} style={{ fontSize: cq(18) }} className="flex justify-between text-white font-semibold">
          <span className="truncate">{i + 1}. {m.name}</span>
          <span className="font-mono">{m.score.toLocaleString()}</span>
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
    <div className="w-full h-full p-[5%] bg-black/50 rounded-[5%] flex flex-col gap-[4%]">
      <div style={{ fontSize: cq(20) }} className="text-white font-black truncate">{vote.form?.name || '투표'}</div>
      {items.slice(0, 4).map((it, i) => (
        <div key={it} className="relative h-[18%] rounded bg-white/15 overflow-hidden">
          <div className="absolute inset-y-0 left-0 bg-[#1b64da]/70" style={{ width: `${[58, 42, 20, 10][i]}%` }} />
          <span style={{ fontSize: cq(16) }} className="relative px-[3%] text-white font-semibold leading-[1.9]">{it}</span>
        </div>
      ))}
    </div>
  );
}
