// 투표 위젯: 투표가 없으면 만들기 화면(VoteSetup), 진행·정지·예약 중이면 진행 화면(VoteRunning).
// 상태는 dataStore.vote, 동작은 api.startVote·pauseVote·setVoteTime 등.
import { CloseIcon, ScheduleIcon } from '../components/icons';
import { useEffect, useRef, useState } from 'react';
import { api } from '../state/app';
import { useData, useNow } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { VOTE_ITEM_MAX, VOTE_ITEM_TEXT_MAX, emptyVoteForm, validateVote, voteDurationSeconds, type VoteField } from '../lib/vote';
import type { VoteForm } from '../types';
import { Button, Confirm, Toggle, fieldClass } from '../components/ui';
import { dateTime as fmt, pad2 } from '../lib/format';
import { VOTE_STATUS_CLASS } from './voteStatus';

/** 투표 (p74~78) */
export default function VoteWidget() {
  const vote = useData((d) => d.vote);
  if (vote.status === 'idle') return <VoteSetup />;
  return <VoteRunning />;
}

/** 투표 만들기 (p74~78): 입력 칸을 채우고 [투표 시작]. 입력 확인은 lib/vote.ts, 틀린 칸으로 포커스를 옮긴다 */
function VoteSetup() {
  const t = useT();
  const presets = useData((d) => d.votePresets);
  const [form, setForm] = useState<VoteForm>(emptyVoteForm);
  const refs = useRef<Partial<Record<VoteField, HTMLElement | null>>>({});
  const set = (patch: Partial<VoteForm>) => setForm((f) => ({ ...f, ...patch }));
  const digits = (v: string) => v.replace(/\D/g, '');
  const field = `${fieldClass} w-full`;

  const applyPreset = (i: number) => {
    const p = presets[i];
    if (!p) return;
    set({
      name: p.name,
      items: [...p.items],
      price: String(p.price),
      freeTickets: String(p.freeTickets),
      hours: String(Math.floor(p.seconds / 3600)),
      minutes: String(Math.floor((p.seconds % 3600) / 60)),
      seconds: String(p.seconds % 60),
    });
  };

  const start = () => {
    const err = validateVote(form, Date.now());
    if (err) {
      api.toast(err.message, 'error');
      refs.current[err.field]?.focus();
      return;
    }
    api.startVote({ ...form, items: form.items.filter((i) => i.trim()) });
  };

  return (
    <div className="h-full flex flex-col">
      <div className="flex-1 overflow-auto p-3 space-y-3 text-body">
        <select aria-label="투표 프리셋 설정" defaultValue="" onChange={(e) => applyPreset(Number(e.target.value))} className={`${field} select`}>
          <option value="" disabled>투표 프리셋 설정</option>
          {presets.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}
        </select>

        <label className="block">
          <span className="font-semibold text-text">투표 이름</span>
          <input ref={(el) => { refs.current.name = el; }} className={`${field} mt-1`} placeholder="투표 이름을 입력해 주세요." maxLength={100} value={form.name} onChange={(e) => set({ name: e.target.value })} />
        </label>

        <div>
          <span className="font-semibold text-text">투표 시간</span>
          {/* 시·분·초를 한 줄에 똑같이 나누고, 한 칸이 5.25rem보다 좁아질 때만 다음 줄로 넘긴다 */}
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {(['hours', 'minutes', 'seconds'] as const).map((k, i) => (
              <span key={k} className="flex flex-1 min-w-[5.25rem] items-center gap-1">
                <input
                  ref={i === 0 ? (el) => { refs.current.time = el; } : undefined}
                  aria-label={['시간', '분', '초'][i]}
                  inputMode="numeric"
                  className={`${field} min-w-0 text-center`}
                  placeholder="00"
                  value={form[k]}
                  onChange={(e) => set({ [k]: digits(e.target.value).slice(0, i === 0 ? 3 : 2) })}
                />
                <span className="text-text-secondary whitespace-nowrap">{['시간', '분', '초'][i]}</span>
              </span>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="font-semibold text-text">투표 금액</span>
            <div className="mt-1 relative">
              <input ref={(el) => { refs.current.price = el; }} inputMode="numeric" className={`${field} pr-9`} value={form.price} onChange={(e) => set({ price: digits(e.target.value) })} />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-text-tertiary">캐시</span>
            </div>
            <span className="text-micro text-text-tertiary">표 당 금액을 뜻합니다. (최소 금액 1,000 캐시)</span>
          </label>
          <label className="block">
            <span className="font-semibold text-text">무료 투표권</span>
            <input ref={(el) => { refs.current.freeTickets = el; }} inputMode="numeric" className={`${field} mt-1`} value={form.freeTickets} onChange={(e) => set({ freeTickets: digits(e.target.value) })} />
            <span className="text-micro text-text-tertiary">도네이터에게 제공되는 무료 투표권의 개수를 뜻합니다.</span>
          </label>
        </div>

        <div>
          <span className="font-semibold text-text">투표 항목</span>
          <div className="mt-1 space-y-1.5">
            {form.items.map((item, i) => (
              <div key={i} className="flex gap-1">
                <input
                  ref={i === 0 ? (el) => { refs.current.items = el; } : undefined}
                  aria-label={`투표 항목 ${i + 1}`}
                  className={field}
                  maxLength={VOTE_ITEM_TEXT_MAX}
                  placeholder="투표의 내용을 작성해 주세요. (10자 이내)"
                  value={item}
                  onChange={(e) => set({ items: form.items.map((x, j) => (j === i ? e.target.value : x)) })}
                />
                {form.items.length > 2 && (
                  <button aria-label="항목 삭제" onClick={() => set({ items: form.items.filter((_, j) => j !== i) })} className="w-[30px] shrink-0 rounded-control text-text-tertiary hover:text-text hover:bg-surface-raised flex items-center justify-center"><CloseIcon size={14} /></button>
                )}
              </div>
            ))}
            {form.items.length < VOTE_ITEM_MAX && (
              <button onClick={() => set({ items: [...form.items, ''] })} className="w-full h-[30px] rounded-control border border-dashed border-line-control text-text-secondary font-semibold hover:text-text hover:bg-surface-raised">+ 항목 추가</button>
            )}
          </div>
        </div>

        <div className="rounded-card bg-surface-raised border border-line p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-text flex items-center gap-1"><ScheduleIcon size={16} /> 투표 시작 예약</span>
            <Toggle size="sm" on={form.reserve} onChange={(v) => set({ reserve: v })} label="투표 시작 예약" />
          </div>
          {form.reserve && (
            <input ref={(el) => { refs.current.reserve = el; }} aria-label="예약 시각" type="datetime-local" step={60} min={fmt(Date.now()).replace(' ', 'T')} className={field} value={form.reserveAt} onChange={(e) => set({ reserveAt: e.target.value })} />
          )}
          <p className="text-micro text-text-tertiary leading-relaxed">투표 시작 예약을 하지 않고 투표 시작 버튼을 누르면 바로 투표가 시작됩니다.<br />투표사용하기가 OFF인 경우 투표가 시작되지 않습니다. 크리에이터 페이지 &gt; 위젯 &gt; 투표 &gt; 투표위젯 설정에서 투표 사용하기가 ON 상태이고, 하단의 [투표 시작] 버튼을 누르면 투표가 시작됩니다.</p>
        </div>
      </div>
      {/* 플로팅 버튼: 스크롤해도 위치 고정 (p76 ①) */}
      <div className="shrink-0 p-2.5 border-t border-line">
        <Button size="lg" className="w-full" onClick={start}>{t('투표 시작')}</Button>
      </div>
    </div>
  );
}

/** 진행 중 · 정지 중 · 예약 대기 중 (p80): 설정 내용을 보여 주고, 시간 수정·정지/재개·종료 버튼은 하단에 고정 */
function VoteRunning() {
  const t = useT();
  const vote = useData((d) => d.vote);
  const now = useNow();
  const [confirmEnd, setConfirmEnd] = useState(false);
  const f = vote.form!;
  const status = vote.status as keyof typeof VOTE_STATUS_CLASS; // 투표가 없을 때(idle)는 이 화면을 그리지 않는다
  // 시간 수정: 투표 시간 칸을 고친 뒤 [시간 수정]을 누르면 새 총 시간으로 바뀐다 (기존 앱과 같은 방식)
  const [time, setTime] = useState({ hours: f.hours, minutes: f.minutes, seconds: f.seconds });
  const timeRef = useRef<HTMLInputElement | null>(null);
  // 다른 기기나 서버에서 시간이 바뀌면 칸도 맞춘다
  useEffect(() => setTime({ hours: f.hours, minutes: f.minutes, seconds: f.seconds }), [f.hours, f.minutes, f.seconds]);
  const digits = (v: string) => v.replace(/\D/g, '');
  const total = voteDurationSeconds({ ...f, ...time });
  const current = voteDurationSeconds(f) ?? 0;
  const remaining = status === 'running' && vote.endsAt ? vote.endsAt - now : status === 'paused' ? (vote.remainingMs ?? 0) : current * 1000;
  const elapsed = status === 'reserved' ? 0 : current * 1000 - remaining;

  const modify = () => {
    if (total === null) {
      api.toast('투표 시간을 올바르게 입력해 주세요.', 'error');
      return timeRef.current?.focus();
    }
    if (total * 1000 <= elapsed + 1000) {
      api.toast('이미 진행된 시간보다 짧게 수정할 수 없습니다.', 'error');
      return timeRef.current?.focus();
    }
    if (total === current) return api.toast('바뀐 투표 시간이 없습니다.');
    api.setVoteTime(total);
  };

  const label = (text: string) => <span className="block font-semibold text-text-secondary text-caption mb-1">{text}</span>;
  return (
    <div className="h-full flex flex-col text-body">
      <div className="flex-1 overflow-auto p-3 space-y-3">
        <div className="flex items-center gap-2">
          <span className={`px-2 py-0.5 rounded-tag text-micro font-bold whitespace-nowrap ${VOTE_STATUS_CLASS[status]}`}>
            {status === 'running' ? '투표 진행 중' : status === 'paused' ? '투표 정지 중' : '예약 대기 중'}
          </span>
          {status === 'running' && vote.endsAt && <span className="font-num font-semibold text-link">- {hms(vote.endsAt - now)}</span>}
          {status === 'reserved' && vote.reservedAt && <span className="font-num font-semibold text-text-secondary">- {hms(vote.reservedAt - now)}</span>}
        </div>

        <section className="rounded-card bg-surface-raised border border-line p-3 space-y-3">
          <div>
            {label('투표 이름')}
            <p className="font-semibold text-text break-all">{f.name}</p>
          </div>
          <div>
            {label('투표 시간')}
            <div className="flex flex-wrap items-center gap-1">
              {(['hours', 'minutes', 'seconds'] as const).map((k, i) => (
                <span key={k} className="flex items-center gap-1">
                  <input
                    ref={i === 0 ? timeRef : undefined}
                    aria-label={`투표 시간 ${['시간', '분', '초'][i]}`}
                    inputMode="numeric"
                    className={`${fieldClass} w-14 text-center`}
                    placeholder="00"
                    value={time[k]}
                    onChange={(e) => setTime((x) => ({ ...x, [k]: digits(e.target.value).slice(0, i === 0 ? 3 : 2) }))}
                  />
                  <span className="text-text-secondary whitespace-nowrap">{['시간', '분', '초'][i]}</span>
                </span>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              {label('투표 금액')}
              <p className="font-num text-text">{Number(f.price).toLocaleString()} 캐시</p>
              <p className="text-micro text-text-tertiary">표 당 금액</p>
            </div>
            <div>
              {label('무료 투표권')}
              <p className="font-num text-text">{Number(f.freeTickets || 0).toLocaleString()}</p>
            </div>
          </div>
        </section>

        <section className="rounded-card bg-surface-raised border border-line p-3">
          {label('투표 항목')}
          <ol className="space-y-1">
            {f.items.map((item, n) => (
              <li key={n} className="flex gap-2 font-semibold text-text">
                <span className="w-5 text-link font-num">{n + 1}</span>
                <span translate="no" className="break-all">{item}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="rounded-card bg-surface-raised border border-line p-3 space-y-2">
          <div>
            {label(status === 'reserved' ? '투표 시작 시간 (예약)' : '투표 시작 시간')}
            <p className="tabular-nums text-text">{vote.startedAt ? fmt(vote.startedAt) : vote.reservedAt ? fmt(vote.reservedAt) : '-'}</p>
          </div>
          <div>
            {label('예상 종료 시간')}
            {status === 'paused' ? (
              <p className="font-semibold text-warning-text">투표 정지 중</p>
            ) : (
              <p className="tabular-nums text-text">{vote.endsAt ? fmt(vote.endsAt) : vote.reservedAt ? fmt(vote.reservedAt + current * 1000) : '-'}</p>
            )}
          </div>
        </section>
      </div>
      {/* 하단 고정 (p80 ①): 시간 수정 · 정지/재개(예약 중이면 예약 대기 중) · 종료 */}
      <div className="shrink-0 p-2.5 action-row border-t border-line">
        <Button onClick={modify}>{t('시간 수정')}</Button>
        {status === 'running' && <Button variant="secondary" onClick={() => api.pauseVote()}>{t('투표 정지')}</Button>}
        {status === 'paused' && <Button variant="secondary" onClick={() => api.resumeVote()}>{t('투표 재개')}</Button>}
        {status === 'reserved' && <Button variant="secondary" disabled>예약 대기 중</Button>}
        <Button variant="danger" onClick={() => setConfirmEnd(true)}>{t('투표 종료')}</Button>
      </div>
      {confirmEnd && <Confirm danger confirmLabel={t('투표 종료')} message="투표를 종료하시겠습니까?" onConfirm={() => { api.endVote(); setConfirmEnd(false); }} onCancel={() => setConfirmEnd(false)} />}
    </div>
  );
}

/** 남은 시간 시:분:초 (p78 1-1 '- 01:03:00'). lib/format.ts의 mmss와 달리 1시간 미만이어도 시를 붙인다 */
function hms(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor(s / 60) % 60)}:${pad2(s % 60)}`;
}
