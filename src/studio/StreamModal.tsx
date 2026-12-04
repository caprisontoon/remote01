// 송출 설정 모달 (YouTube) · 방송 종료 확인 모달
import { CircleCheck, KeyRound, Link2, Lock, Square, TriangleAlert, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from '../state/store';
import { DROPPED_WARN, stopStream } from './agent';
import { SBtn, Seg, Tag, inputCls } from './parts';
import { bitrateRange, resLabel, studioStore, type StreamSettings } from './studioStore';
import { desktop } from '../platform';
import { capsStore, engine } from './engineClient';
import { useNow } from '../lib/hooks';

const SERVERS: [string, string][] = [
  ['rtmp://a.rtmp.youtube.com/live2', '기본'],
  ['rtmp://b.rtmp.youtube.com/live2?backup=1', '백업'],
  ['rtmps://a.rtmps.youtube.com:443/live2', '보안 RTMPS'],
];
const ENCODERS: [StreamSettings['encoder'], string][] = [
  ['auto', '자동 (추천)'],
  ['nvenc', 'NVIDIA NVENC (하드웨어)'],
  ['qsv', 'Intel QuickSync (하드웨어)'],
  ['amf', 'AMD AMF (하드웨어)'],
  ['x264', '소프트웨어 (CPU)'],
];
/** 목업: 계정 연결 시 보여 줄 채널 */
const MOCK_CHANNEL = { name: '피곤한고양이 TV', handle: '@tired_cat' };

function Shell({ width, onClose, children, label }: { width: string; onClose: () => void; children: ReactNode; label: string }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-modal flex items-center justify-center bg-scrim p-4" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal aria-label={label} className={`pop w-full ${width} max-h-[92vh] flex flex-col rounded-card bg-surface border border-line text-text shadow-float overflow-hidden`}>
        {children}
      </div>
    </div>
  );
}

export function StreamSettingsModal({ onClose }: { onClose: () => void }) {
  const saved = useStore(studioStore, (s) => s.stream);
  const [f, setF] = useState<StreamSettings>(saved);
  const [showKey, setShowKey] = useState(false);
  const set = <K extends keyof StreamSettings>(k: K, v: StreamSettings[K]) => setF((x) => ({ ...x, [k]: v }));
  const [lo, hi] = bitrateRange(f);
  const inRange = f.bitrate >= lo && f.bitrate <= hi;
  const server = SERVERS.find((x) => x[0] === f.server) ?? SERVERS[0];
  const label = 'block text-caption font-semibold text-text-secondary mb-1.5';
  const caps = useStore(capsStore, (x) => x.caps);
  const loading = useStore(capsStore, (x) => x.loading);
  const real = !!engine;
  const [keyError, setKeyError] = useState<string | null>(null);
  const save = async () => {
    let next = f;
    // 설치형: 스트림 키는 이 PC에 암호화해 저장하고 화면 상태에는 두지 않는다
    if (real && f.method === 'key' && f.key.trim()) {
      if (f.key.trim().length < 8) return setKeyError('스트림 키가 너무 짧습니다.');
      await engine!.saveKey(f.key.trim());
      next = { ...f, key: '', keySaved: true };
    }
    studioStore.set({ stream: next });
    onClose();
  };
  const clearKey = async () => {
    await engine?.clearKey();
    setF((x) => ({ ...x, key: '', keySaved: false }));
    studioStore.set((s) => ({ stream: { ...s.stream, key: '', keySaved: false } }));
  };
  return (
    <Shell width="max-w-[760px]" onClose={onClose} label="송출 설정">
      <header className="h-14 shrink-0 flex items-center pl-5 pr-3 border-b border-line">
        <h2 className="text-[1rem] font-bold">송출 설정</h2>
        <button aria-label="닫기" onClick={onClose} className="ml-auto w-8 h-8 rounded-control flex items-center justify-center text-text-secondary hover:text-text hover:bg-surface-raised">
          <X size={17} />
        </button>
      </header>
      <div className="flex-1 min-h-0 flex">
        <nav className="w-44 shrink-0 bg-canvas border-r border-line p-2">
          <div className="px-2 pt-1 pb-2 text-micro font-semibold text-text-tertiary">플랫폼</div>
          <button aria-pressed className="w-full h-10 px-2.5 rounded-control bg-brand-tint shadow-[inset_3px_0_0_rgb(var(--live))] flex items-center gap-2 text-body font-bold text-text">
            <span className="w-4 h-3 rounded-[3px] bg-[#ff0033] flex items-center justify-center">
              <span className="w-0 h-0 border-y-[3px] border-y-transparent border-l-[5px] border-l-white" />
            </span>
            YouTube
          </button>
          {['트위치', '치지직'].map((p) => (
            <div key={p} aria-disabled className="mt-1 h-10 px-2.5 rounded-control flex items-center gap-2 text-body text-text-tertiary">
              <span className="w-4 h-4 rounded-[3px] bg-surface-raised border border-line" />
              {p}
              <span className="ml-auto text-micro">준비 중</span>
            </div>
          ))}
        </nav>

        <div className="flex-1 min-w-0 overflow-y-auto p-5 space-y-4">
          <div>
            <span className={label}>연결 방식</span>
            <div role="radiogroup" className="grid grid-cols-2 gap-2">
              {(
                [
                  ['account', <Link2 key="i" size={15} />, '유튜브 계정 연결', '방송 제목·공개 범위까지 여기서 정해요', true],
                  ['key', <KeyRound key="i" size={15} />, '스트림 키 입력', '유튜브 스튜디오에서 키를 복사해 넣어요', false],
                ] as const
              ).map(([m, icon, t, d, rec]) => (
                <button
                  key={m}
                  role="radio"
                  aria-checked={f.method === m}
                  // 설치형 1단계는 스트림 키로만 송출한다 (계정 연결은 다음 단계)
                  disabled={real && m === 'account'}
                  onClick={() => set('method', m)}
                  className={`text-left rounded-[8px] border px-3 py-2.5 disabled:opacity-50 disabled:cursor-not-allowed ${f.method === m ? 'bg-brand-tint border-live' : 'bg-surface-raised border-line hover:border-line-control'}`}
                >
                  <span className="flex items-center gap-1.5 text-body font-bold text-text">
                    {icon} {t} {real && m === 'account' ? <Tag tone="muted">다음 단계</Tag> : rec && <Tag tone="success">추천</Tag>}
                  </span>
                  <span className="block mt-0.5 text-micro text-text-secondary">{d}</span>
                </button>
              ))}
            </div>
          </div>

          {f.method === 'key' ? (
            <>
              <div>
                <span className={label}>서버</span>
                <div className={`${inputCls} relative flex items-center`}>
                  <span className="font-semibold">{server[1]}</span>
                  <span className="ml-auto mr-5 text-micro font-num text-text-tertiary truncate">{server[0].replace(/\?.*$/, '')}</span>
                  <svg viewBox="0 0 24 24" width="14" height="14" className="absolute right-3 text-text-secondary" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                  <select aria-label="서버" value={f.server} onChange={(e) => set('server', e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer">
                    {SERVERS.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l} ({v.replace(/\?.*$/, '')})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <span className={label}>스트림 키</span>
                <div className="flex gap-2">
                  <input
                    aria-label="스트림 키"
                    className={`${inputCls} flex-1 font-num`}
                    type={showKey ? 'text' : 'password'}
                    autoComplete="off"
                    value={f.key}
                    onChange={(e) => {
                      setKeyError(null);
                      set('key', e.target.value);
                    }}
                    placeholder={f.keySaved ? '저장된 키 사용 중 · 바꾸려면 새 키를 넣으세요' : 'xxxx-xxxx-xxxx-xxxx-xxxx'}
                  />
                  <SBtn variant="secondary" className="!h-9" onClick={() => setShowKey((v) => !v)}>
                    {showKey ? '가리기' : '보기'}
                  </SBtn>
                  {real && f.keySaved && (
                    <SBtn variant="outline" className="!h-9" onClick={() => void clearKey()}>
                      키 지우기
                    </SBtn>
                  )}
                </div>
                {keyError && <p className="mt-1.5 text-micro text-danger-text">{keyError}</p>}
                <p className="mt-1.5 text-micro text-text-tertiary">유튜브 스튜디오 › 라이브 스트리밍 › 스트림 키를 복사해 넣으세요. 키는 이 PC에만 저장해요.</p>
              </div>
            </>
          ) : (
            <>
              {f.channel ? (
                <div className="rounded-[8px] border border-line bg-surface-raised px-3 py-2.5 flex items-center gap-3">
                  <span className="w-9 h-9 rounded-pill bg-[#3b2a4a] text-white text-body font-bold flex items-center justify-center">{f.channel.slice(0, 1)}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-body font-bold truncate">{f.channel}</div>
                    <div className="text-micro text-text-tertiary">{MOCK_CHANNEL.handle} · 연결됨</div>
                  </div>
                  <SBtn size="sm" variant="outline" onClick={() => set('channel', '')}>
                    연결 해제
                  </SBtn>
                </div>
              ) : (
                <div className="rounded-[8px] border border-dashed border-line-control p-4 text-center space-y-2">
                  <p className="text-caption text-text-secondary">유튜브 계정으로 로그인하면 방송을 만들고 제목·공개 범위를 여기서 정할 수 있어요. (목업: 실제 로그인 없이 연결된 것처럼 표시)</p>
                  <SBtn variant="primary" size="lg" onClick={() => set('channel', MOCK_CHANNEL.name)}>
                    YouTube 계정 연결
                  </SBtn>
                </div>
              )}
              <div>
                <span className={label}>방송 제목</span>
                <input aria-label="방송 제목" className={inputCls} value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="롤 랭크 올리기 · 다이아 가자" disabled={!f.channel} />
              </div>
              <div>
                <span className={label}>공개 범위</span>
                <Seg
                  label="공개 범위"
                  value={f.privacy}
                  options={[
                    ['public', '공개'],
                    ['unlisted', '일부 공개'],
                    ['private', '비공개'],
                  ]}
                  onChange={(v) => set('privacy', v)}
                />
              </div>
            </>
          )}

          <div className="pt-4 border-t border-line space-y-3">
            <div className="text-body font-bold">출력</div>
            {real && (
              <p className={`rounded-control px-3 py-2 text-caption ${caps && !caps.available ? 'bg-danger-tint text-danger-text' : 'bg-surface-raised text-text-secondary'}`}>
                {loading
                  ? '이 PC의 송출 엔진·인코더를 확인하는 중…'
                  : caps && !caps.available
                    ? `이 PC에서는 실제 송출을 할 수 없어요: ${caps.reason ?? ''}`
                    : `실제 송출 · 인코더 ${caps?.autoEncoder ?? '확인 중'} 사용 가능 · 1단계 송출은 30fps까지예요`}
              </p>
            )}
            <div className="grid grid-cols-2 gap-x-3 gap-y-3">
              <div>
                <span className={label}>해상도</span>
                <Seg
                  label="해상도"
                  value={f.resolution}
                  options={[
                    ['1920x1080', '1080p'],
                    ['1280x720', '720p'],
                  ]}
                  onChange={(v) => set('resolution', v)}
                />
              </div>
              <div>
                <span className={label}>프레임</span>
                <Seg
                  label="프레임"
                  value={f.fps}
                  disabled={real && (caps?.maxFps ?? 30) < 60 ? [60] : []}
                  options={[
                    [60, '60fps'],
                    [30, '30fps'],
                  ]}
                  onChange={(v) => set('fps', v)}
                />
              </div>
              <div>
                <span className={label}>인코더</span>
                <select aria-label="인코더" className={inputCls} value={f.encoder} onChange={(e) => set('encoder', e.target.value as StreamSettings['encoder'])}>
                  {ENCODERS.map(([v, l]) => (
                    <option key={v} value={v}>
                      {v === 'auto' && caps?.autoEncoder ? `자동 (추천) · 이 PC: ${caps.autoEncoder}` : l}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <span className={label}>비트레이트</span>
                <div className="relative">
                  <input aria-label="비트레이트" inputMode="numeric" className={`${inputCls} pr-12 font-num font-semibold`} value={f.bitrate.toLocaleString()} onChange={(e) => set('bitrate', Number(e.target.value.replace(/[^\d]/g, '')) || 0)} />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-caption text-text-tertiary">kbps</span>
                </div>
              </div>
            </div>
            {inRange ? (
              <p className="flex items-center gap-1.5 text-caption text-success">
                <CircleCheck size={14} /> {resLabel(f)} {f.fps}fps 권장 범위({lo.toLocaleString()}~{hi.toLocaleString()}kbps) 안이에요
              </p>
            ) : (
              <p className="flex items-center gap-1.5 text-caption text-warning-text">
                <TriangleAlert size={14} /> {f.bitrate < lo ? '권장보다 낮아요 · 화질이 흐려질 수 있어요' : '권장보다 높아요 · 끊길 수 있어요'} ({lo.toLocaleString()}~{hi.toLocaleString()}kbps)
              </p>
            )}
          </div>
        </div>
      </div>
      <footer className="h-16 shrink-0 flex items-center gap-2 px-5 border-t border-line">
        <span className="flex items-center gap-1.5 text-caption text-text-secondary">
          <Lock size={13} /> 연결 정보와 키는 이 PC에만 저장해요
        </span>
        <SBtn variant="outline" size="lg" className="ml-auto" onClick={onClose}>
          취소
        </SBtn>
        <SBtn variant="primary" size="lg" onClick={() => void save()}>
          저장
        </SBtn>
      </footer>
    </Shell>
  );
}

/** 방송 종료 확인. variant 'window' = 방송 중 스튜디오 창 닫기 (추가 전달서 §1) */
export function StopModal({ elapsed, onClose, variant = 'stop' }: { elapsed: string; onClose: () => void; variant?: 'stop' | 'window' }) {
  const dropped = useStore(studioStore, (s) => s.stats.dropped);
  const win = variant === 'window';
  return (
    <Shell width="max-w-[420px]" onClose={onClose} label={win ? '방송 중이에요' : '방송 종료'}>
      <div className="p-5">
        <div className="flex gap-3">
          <span className="w-9 h-9 shrink-0 rounded-pill bg-danger-tint text-danger-text flex items-center justify-center">
            <Square size={12} fill="currentColor" />
          </span>
          <div>
            <h2 className="text-[1rem] font-bold">{win ? '방송 중이에요' : '방송을 종료할까요?'}</h2>
            <p className="mt-1 text-body text-text-secondary">{win ? '창을 닫으면 방송이 종료돼요.' : 'YouTube 송출이 바로 끊기고, 시청자 화면에서 방송이 끝나요.'}</p>
          </div>
        </div>
        <div className="mt-4 ml-12 grid grid-cols-2 gap-2">
          <div className="rounded-control bg-surface-raised px-3 py-2">
            <div className="text-micro text-text-tertiary">방송 시간</div>
            <div className="text-body font-num font-semibold">{elapsed}</div>
          </div>
          <div className="rounded-control bg-surface-raised px-3 py-2">
            <div className="text-micro text-text-tertiary">끊긴 프레임</div>
            <div className={`text-body font-num font-semibold ${dropped >= DROPPED_WARN ? 'text-warning-text' : ''}`}>{dropped.toLocaleString()}</div>
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <SBtn variant="secondary" size="lg" autoFocus onClick={onClose}>
            계속 방송하기
          </SBtn>
          <SBtn
            variant="danger"
            size="lg"
            onClick={() => {
              onClose();
              stopStream();
              // 창 닫기: 종료가 끝나면(송출 상태 off를 알린 뒤) 창을 닫는다
              if (win) setTimeout(() => desktop?.studio?.closeNow(), 1000);
            }}
          >
            {win ? '방송 종료하고 닫기' : '방송 종료'}
          </SBtn>
        </div>
      </div>
    </Shell>
  );
}

/** 설치형: 방송 중에 스튜디오 창을 닫으려 할 때 (메인 프로세스가 요청) */
export function CloseLiveModal({ onClose }: { onClose: () => void }) {
  const live = useStore(studioStore, (s) => s.live);
  const now = useNow();
  const sec = live.state === 'live' ? Math.max(0, Math.floor((now - live.since) / 1000)) : 0;
  const t = [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map((n) => String(n).padStart(2, '0')).join(':');
  return <StopModal variant="window" elapsed={t} onClose={onClose} />;
}
