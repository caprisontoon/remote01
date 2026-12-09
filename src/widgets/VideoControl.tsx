// 영상 후원 제어 위젯: 영상 자동 재생 · 음성만 재생 켜기/끄기 (dataStore.video, api.setVideo).
import { api } from '../state/app';
import { useData } from '../lib/hooks';
import { Toggle } from '../components/ui';

const ROWS = [
  { key: 'autoplay' as const, label: '자동 재생' },
  { key: 'audioOnly' as const, label: '음성만 재생' },
];

/**
 * 영상 후원 제어 (p72). 자동 재생 OFF면 영상 후원은 '대기 중인 후원'에서 확인 후 수락한다.
 * 후원 알림 위젯과 같은 모양: 항목 이름과 토글만 가로로 (설명글 없음).
 */
export default function VideoControl() {
  const video = useData((d) => d.video);
  return (
    <div className="p-3 grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-2">
      {ROWS.map((r) => (
        <div key={r.key} className="rounded-card bg-surface-raised border border-line px-2.5 py-2 flex items-center justify-between gap-2">
          <span className="text-caption font-semibold text-text truncate">{r.label}</span>
          <Toggle size="sm" on={video[r.key]} onChange={(v) => api.setVideo({ [r.key]: v })} label={r.label} />
        </div>
      ))}
    </div>
  );
}
