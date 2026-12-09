// 서버 응답 값 읽기 도우미 (순수 함수).
// 투네이션 서버는 같은 값을 숫자로도 글자로도("1,000") 보내서, 변환 파일(toonaServer.ts, serverWidgets.ts)이 이 둘로 읽는다.
// 설치형 메인 프로세스도 toonaServer.ts를 거쳐 이 파일을 쓰므로 브라우저 전용 기능을 넣지 않는다.

/** 숫자 또는 숫자 글자(쉼표 허용) → 숫자. 읽지 못하면 fallback */
export const num = (v: unknown, fallback = 0) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/,/g, '')) : NaN;
  return Number.isFinite(n) ? n : fallback;
};

/** 글자 또는 숫자 → 글자. 그 밖(객체·null 등)은 undefined */
export const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined);
