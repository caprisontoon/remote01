// 볼륨 제어 위젯: 후원 기능별 볼륨 막대 (dataStore.volume, api.setVolume).
import { api } from '../state/app';
import { useData } from '../lib/hooks';
import type { VolumeKey } from '../types';

const ITEMS: { key: VolumeKey; label: string }[] = [
  { key: 'tts', label: 'TTS' },
  { key: 'video', label: '영상' },
  { key: 'voice', label: '음성' },
  { key: 'roulette', label: '룰렛' },
  { key: 'luckybox', label: '럭키박스' },
  { key: 'play', label: '플레이' },
  { key: 'draw', label: '뽑기' },
];

/** 넓은 칸에서 막대 끝을 진한 선으로 표시하는 구간(%). 이 밖에서는 선이 이름이나 숫자 뒤에 겹쳐 읽기 어렵다 */
const EDGE_LINE_FROM = 25;
const EDGE_LINE_TO = 82;

/**
 * 볼륨 제어 (p68): 각 후원 기능의 볼륨 조절.
 * 이름·막대·숫자를 나란히 두면 좁은 창에서 막대가 사라져서, 줄 전체를 막대로 쓰고 이름과 숫자를 그 안에 넣는다 (2.17.20).
 * 조작은 줄을 덮은 투명한 input[type=range]가 맡아 끌기·키보드·화면 낭독기가 기본 동작 그대로다. 모양은 index.css의 .volume-*.
 */
export default function Volume() {
  const volume = useData((d) => d.volume);
  return (
    <div className="volume-widget">
      <div className="volume-rows">
        {ITEMS.map(({ key, label }) => {
          const value = volume[key];
          const edgeLine = value >= EDGE_LINE_FROM && value <= EDGE_LINE_TO;
          return (
            <label key={key} className={`volume-row ${edgeLine ? 'volume-row-edge' : ''}`} style={{ '--fill': `${value}%` } as React.CSSProperties}>
              <span className="font-semibold text-text truncate">{label}</span>
              <span className="shrink-0 font-num font-semibold text-text">{value}%</span>
              <input type="range" min={0} max={100} value={value} onChange={(e) => api.setVolume(key, Number(e.target.value))} aria-label={`${label} 볼륨`} />
            </label>
          );
        })}
      </div>
    </div>
  );
}
