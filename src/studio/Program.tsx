// 숨은 방송 화면 창 (#/program, 오프스크린 렌더링) — 방송에 나가는 화면을 송출 크기 그대로 그린다.
// 메인 프로세스가 이 창이 그린 프레임을 ffmpeg로 넘기고, 이 창은 섞은 소리(PCM)를 보낸다. 편집 표시(선택 테두리·칩)는 없다.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { desktop, type ProgramScene } from '../platform';
import { SourceView } from './Preview';
import { StreamVideo, getCamera, getDesktopAudio, getMic, getScreenStream } from './media';
import type { AudioChannel, StudioSource } from './studioStore';

const log = (t: string) => desktop?.program?.log(t);

export function ProgramOutput() {
  const [p, setP] = useState<{ scene: ProgramScene; width: number; height: number } | null>(null);
  useEffect(() => desktop?.program?.onScene((x) => setP(x)), []);
  useProgramAudio(p?.scene.mixer ?? null, p?.scene.screenId ?? null);
  // 화면이 멈춰 있어도 프레임이 계속 나가게 (오프스크린은 바뀐 곳이 있을 때만 그린다)
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((v) => (v + 1) % 2), 500);
    return () => clearInterval(t);
  }, []);
  if (!p) return <div className="fixed inset-0 bg-black" />;
  return (
    <div className="fixed inset-0 bg-black overflow-hidden select-none" style={{ containerType: 'size' }}>
      {[...p.scene.sources].reverse().map((src) =>
        src.visible ? (
          <div key={src.id} className="absolute" style={{ left: `${src.x * 100}%`, top: `${src.y * 100}%`, width: `${src.w * 100}%`, height: `${src.h * 100}%` }}>
            <ProgramSource src={src} screenId={p.scene.screenId} width={p.width} />
          </div>
        ) : null,
      )}
      {/* 1px 깜빡임: 정지 화면에서도 프레임이 나가게 한다 (눈에 띄지 않는 오른쪽 아래 점) */}
      <span className="absolute right-0 bottom-0 w-px h-px" style={{ background: tick ? '#010101' : '#000000' }} />
    </div>
  );
}

/** 실제 캡처 소스(화면·게임·창·웹캠)는 영상으로, 나머지(위젯·텍스트·이미지)는 미리보기와 같은 모양으로 */
function ProgramSource({ src, screenId, width }: { src: StudioSource; screenId: string | null; width: number }) {
  const id = String(src.options?.screenId ?? screenId ?? '');
  const getScreen = useCallback(() => (id ? getScreenStream(id, Math.max(1280, width), 30) : Promise.reject(new Error('화면 없음'))), [id, width]);
  if ((src.kind === 'display' || src.kind === 'game' || src.kind === 'window') && id) return <StreamVideo get={getScreen} fallback={<SourceView src={src} />} />;
  if (src.kind === 'webcam') return <StreamVideo get={getCamera} fit="cover" fallback={<SourceView src={src} />} />;
  return <SourceView src={src} />;
}

/**
 * 소리 섞기: 마이크 + 데스크톱 소리(윈도우 루프백)를 오디오 믹서 볼륨·음소거대로 섞어 48kHz 스테레오 PCM으로 메인 프로세스에 보낸다.
 * 채널별 소리 크기(레벨 미터)도 1초에 8번 보낸다.
 */
function useProgramAudio(mixer: AudioChannel[] | null, screenId: string | null) {
  const graph = useRef<{ ctx: AudioContext; gains: Map<string, GainNode>; analysers: Map<string, AnalyserNode> } | null>(null);
  const kinds = useMemo(() => (mixer ?? []).map((c) => `${c.id}:${c.kind}`).join(','), [mixer]);

  // 그래프 만들기 (채널 구성이 바뀔 때만)
  useEffect(() => {
    if (!mixer) return;
    const ctx = new AudioContext({ sampleRate: 48000 });
    const gains = new Map<string, GainNode>();
    const analysers = new Map<string, AnalyserNode>();
    const bus = ctx.createGain();
    const proc = ctx.createScriptProcessor(2048, 2, 2);
    const sink = ctx.createGain();
    sink.gain.value = 0; // 스피커로는 내보내지 않는다
    bus.connect(proc);
    proc.connect(sink);
    sink.connect(ctx.destination);
    proc.onaudioprocess = (e) => {
      const l = e.inputBuffer.getChannelData(0);
      const r = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : l;
      const out = new Float32Array(l.length * 2);
      for (let i = 0; i < l.length; i++) {
        out[2 * i] = l[i];
        out[2 * i + 1] = r[i];
      }
      desktop?.program?.audio(out.buffer);
    };
    graph.current = { ctx, gains, analysers };
    const streams: MediaStream[] = [];
    let alive = true;
    for (const ch of mixer) {
      const g = ctx.createGain();
      g.gain.value = ch.muted ? 0 : ch.volume / 100;
      const a = ctx.createAnalyser();
      a.fftSize = 512;
      g.connect(a);
      g.connect(bus);
      gains.set(ch.id, g);
      analysers.set(ch.id, a);
      const src = ch.kind === 'mic' ? getMic() : ch.kind === 'desktop' && screenId ? getDesktopAudio(screenId) : Promise.resolve(null);
      void src.then((s) => {
        if (!s) return log(`${ch.name}: 소리를 받지 못함`);
        if (!alive) return s.getTracks().forEach((t) => t.stop());
        streams.push(s);
        ctx.createMediaStreamSource(s).connect(g);
        log(`${ch.name}: 연결 (${s.getAudioTracks()[0]?.label ?? ''})`);
      });
    }
    void ctx.resume();
    const meter = setInterval(() => {
      const levels: Record<string, number> = {};
      const buf = new Float32Array(512);
      for (const [id, a] of analysers) {
        a.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        // RMS → 0~1 (대략 -60dB~0dB)
        const db = 20 * Math.log10(Math.sqrt(sum / buf.length) + 1e-9);
        levels[id] = Math.max(0, Math.min(1, (db + 60) / 60));
      }
      desktop?.program?.levels(levels);
    }, 125);
    return () => {
      alive = false;
      clearInterval(meter);
      streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
      void ctx.close();
      graph.current = null;
    };
  }, [kinds, screenId]);

  // 볼륨·음소거만 바뀌면 그래프는 그대로 두고 값만 바꾼다
  useEffect(() => {
    const g = graph.current;
    if (!g || !mixer) return;
    for (const ch of mixer) g.gains.get(ch.id)?.gain.setTargetAtTime(ch.muted ? 0 : ch.volume / 100, g.ctx.currentTime, 0.02);
  }, [mixer]);
}
