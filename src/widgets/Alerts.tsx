// 후원 알림 위젯: 후원 종류별로 통합 알림창에 알림을 띄울지 켜고 끈다 (dataStore.alerts, api.setAlert).
import { api } from '../state/app';
import { useData } from '../lib/hooks';
import type { AlertKey } from '../types';
import { Toggle } from '../components/ui';

// 순서: 투네이션 후원 → 투네 애드 → 유튜브 → 트위치 (→ 치지직)
const GROUPS: { title: string; items: { key: AlertKey; label: string }[] }[] = [
  { title: '투네이션 후원 알림', items: [{ key: 'toonation', label: '투네이션 후원' }] },
  { title: '투네 애드 알림', items: [{ key: 'toneAd', label: '투네 애드' }] },
  { title: '유튜브 알림', items: [{ key: 'ytSuperchat', label: '슈퍼쳇' }, { key: 'ytMembership', label: '멤버십' }, { key: 'ytSubscribe', label: '유튜브 구독' }] },
  {
    title: '트위치 알림',
    items: [
      { key: 'twitchBits', label: '비트 후원' },
      { key: 'twitchSubscribe', label: '트위치 구독' },
      { key: 'twitchGiftSub', label: '구독 선물' },
      { key: 'twitchGiftSubCount', label: '구독 선물 개수' },
      { key: 'twitchRaid', label: '레이드' },
      { key: 'twitchFollow', label: '팔로우' },
      { key: 'twitchHost', label: '호스팅' },
    ],
  },
  { title: '치지직 알림', items: [{ key: 'chzzkCheese', label: '치즈 후원' }, { key: 'chzzkSubscribe', label: '치지직 구독' }] },
];

/** 후원 알림 (p71): 각 후원 종류별 알림 노출 여부 */
export default function Alerts() {
  const alerts = useData((d) => d.alerts);
  return (
    <div className="p-3 space-y-3">
      {GROUPS.map((g) => (
        <section key={g.title}>
          <h3 className="text-caption font-semibold text-text-secondary mb-1.5">{g.title}</h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-2">
            {g.items.map((i) => (
              <div key={i.key} className="rounded-card bg-surface-raised border border-line px-2.5 py-2 flex items-center justify-between gap-2">
                <span className="text-caption font-semibold text-text truncate">{i.label}</span>
                <Toggle size="sm" on={alerts[i.key]} onChange={(v) => api.setAlert(i.key, v)} label={i.label} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
