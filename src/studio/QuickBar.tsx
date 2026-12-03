// 스튜디오 안 퀵 제어 (추가 전달서 §3): 오른쪽 패널 맨 위, 탭 위에 고정.
// 알림·그림·뽑기 [일시 정지 | 스킵] + [대기 중인 후원] 팝오버. 리모컨 퀵 제어·대기 중인 후원 위젯과 같은 상태를 쓴다.
import { ChevronDown, Pause, Play, SkipForward, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../state/app';
import { useData } from '../lib/hooks';
import { Popover } from '../components/ui';
import { PendingView } from '../widgets/Pending';
import type { QuickKind } from '../types';
import { showRemote } from './studioWindow';

const GROUPS: { kind: QuickKind; label: string }[] = [
  { kind: 'alert', label: '알림' },
  { kind: 'drawing', label: '그림' },
  { kind: 'draw', label: '뽑기' },
];

export function QuickBar() {
  const paused = useData((d) => d.paused);
  const count = useData((d) => d.pending.length);
  const [btn, setBtn] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open]);

  return (
    <section aria-label="퀵 제어" className="shrink-0 bg-canvas border-b border-line px-3 pt-2.5 pb-3 space-y-2">
      <div className="flex items-center">
        <h2 className="text-caption font-bold text-text-secondary">퀵 제어</h2>
        <button
          ref={setBtn}
          aria-expanded={open}
          aria-label={`대기 중인 후원 ${count}건`}
          onClick={() => setOpen((v) => !v)}
          className={`ml-auto h-7 pl-2.5 pr-1.5 rounded-control border flex items-center gap-1.5 text-caption font-bold text-text ${open ? 'bg-brand-tint border-brand-tint-line' : 'bg-surface-raised border-line-strong hover:bg-surface-sunken'}`}
        >
          대기 중인 후원
          {count > 0 && <span className="min-w-[18px] h-[18px] px-1 rounded-pill bg-danger text-white text-[10px] font-bold leading-[18px] text-center">{count}</span>}
          <ChevronDown size={14} className={`text-text-secondary transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        <Popover anchor={btn} open={open} onClose={() => setOpen(false)} align="right" className="w-[360px] !z-[14500] !border-line-strong">
          <div className="h-11 shrink-0 flex items-center gap-2 pl-3.5 pr-1.5 border-b border-line">
            <span className="text-body font-bold">대기 중인 후원</span>
            {count > 0 && <span className="min-w-[18px] h-[18px] px-1 rounded-pill bg-danger text-white text-[10px] font-bold leading-[18px] text-center">{count}</span>}
            <button
              onClick={() => {
                setOpen(false);
                showRemote('pending');
              }}
              className="ml-auto h-7 px-2 rounded-control text-caption font-semibold text-link hover:bg-surface-raised"
            >
              리모컨에서 보기
            </button>
            <button aria-label="닫기" onClick={() => setOpen(false)} className="w-7 h-7 rounded-control flex items-center justify-center text-text-secondary hover:text-text hover:bg-surface-raised">
              <X size={15} />
            </button>
          </div>
          <div className="max-h-[480px] min-h-[120px] flex flex-col overflow-y-auto">
            <PendingView studio emptyText="대기 중인 후원이 없어요" />
          </div>
        </Popover>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {GROUPS.map((g) => {
          const on = paused[g.kind];
          return (
            <div key={g.kind} className={`h-8 flex rounded-control border overflow-hidden ${on ? 'bg-warning border-warning text-text-on-warning' : 'bg-surface-raised border-line-strong text-text'}`}>
              <button
                aria-pressed={on}
                aria-label={on ? `${g.label} 일시 정지 중, 누르면 다시 시작` : `${g.label} 일시 정지`}
                onClick={() => api.togglePause(g.kind)}
                className={`flex-1 min-w-0 px-1.5 flex items-center justify-center gap-1 text-caption font-bold whitespace-nowrap ${on ? 'hover:brightness-105' : 'hover:bg-surface-sunken'}`}
              >
                {on ? <Play size={12} className="shrink-0" /> : <Pause size={12} className="shrink-0" />}
                <span className="truncate">{on ? `${g.label} 정지 중` : g.label}</span>
              </button>
              <button
                aria-label={`${g.label} 스킵`}
                title={`${g.label} 스킵`}
                onClick={() => api.skip(g.kind)}
                className={`w-7 shrink-0 flex items-center justify-center border-l ${on ? 'border-text-on-warning/20 hover:brightness-105' : 'border-line-strong hover:bg-surface-sunken'}`}
              >
                <SkipForward size={13} />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
