// 시간·날짜 글자 만들기 (화면 표시용).
// 여러 위젯이 같은 모양의 시각을 각자 만들던 것을 한 곳에 모았다. 모두 이 컴퓨터 시간대 기준이다.
// 금액(formatCash)과 '3분 전' 같은 상대 시간(relativeTime)은 후원 규칙과 함께 lib/donation.ts에 있다.

/** 두 자리로 채우기: 7 → "07" */
export const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * 남은 시간·지난 시간(ms) → "mm:ss", 1시간 이상이면 "hh:mm:ss".
 * 서버가 마감 시간을 주지 않는 항목(예: 수락 전 퀘스트)은 Infinity가 오므로 "--:--"로 보인다.
 */
export const mmss = (ms: number) => {
  if (!Number.isFinite(ms)) return '--:--';
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${pad2(h)}:${pad2(m)}:${pad2(sec)}` : `${pad2(m)}:${pad2(sec)}`;
};

/** 2026-01-13 17:36:39 (크루 후원 내역·투표 시작/종료 시각) */
export const dateTime = (ms: number) => {
  const d = new Date(ms);
  return `${ymd(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
};

/** 2024-02-08 (알림 목록 날짜, 뽑기 검색 기간 칸 값) */
export const ymd = (t: number | Date) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};
