// 투네이션 로고 (토큰 문서 §6 [v1.2]).
// 원본(docs/design/brand/)은 5000px 안팎이라, 앱에는 높이 96px로 줄인 사본(src/assets/brand/)을 쓴다.
// 테마가 다크면 -dark 파일, 라이트면 일반 파일. CSS로 로고를 그리지 않는다.
import { useSettings } from '../lib/hooks';
import { useT } from '../lib/i18n';
import logoEn96 from '../assets/brand/toonation-logo-primary-96.png';
import logoEnDark96 from '../assets/brand/toonation-logo-primary-dark-96.png';
import logoKr96 from '../assets/brand/toonation-logo-primary-kr-96.png';
import logoKrDark96 from '../assets/brand/toonation-logo-primary-kr-dark-96.png';
import remoconIcon from '../assets/brand/remocon-icon-96.png';

const FILES = {
  en: { light: logoEn96, dark: logoEnDark96 },
  kr: { light: logoKr96, dark: logoKrDark96 },
} as const;

/** 로고 이미지. 스플래시·로그인 화면에 쓴다. */
export function Logo({ height, lang = 'en', className = '' }: { height: number; lang?: 'en' | 'kr'; className?: string }) {
  const theme = useSettings((s) => s.theme);
  return <img src={FILES[lang][theme]} alt="toonation" style={{ height }} className={`block w-auto select-none ${className}`} draggable={false} />;
}

/** 리모컨 앱 아이콘. 상단 바 왼쪽(PC·모바일)에 쓴다 (2.17.9). 바탕색이 있어 다크·라이트 공용. 그림은 npm run icons가 만든다. */
export function RemoconIcon({ size = 28 }: { size?: number }) {
  return <img src={remoconIcon} alt="투네이션 리모컨" width={size} height={size} className="block shrink-0 select-none" draggable={false} />;
}

/**
 * 좁은 창(모바일 화면) 머리줄에서 아이콘 옆에 쓰는 앱 이름 (2.17.23).
 * 자리가 모자라면(글자 크기 '크게', 이름이 긴 언어) "투네이…"처럼 잘리지 않고 통째로 숨는다 — 줄바꿈된 글자를 한 줄 높이 밖으로 밀어내 가리는 방식.
 * 아이콘과의 간격(8px)은 글자 쪽에 둔다(-ml-2 / pl-2). 이름이 숨었을 때 간격만 남아 아이콘을 누르지 않게.
 * 버튼이 아니라서 설치형에서는 이 글자를 잡고 창을 옮길 수 있다.
 */
export function RemoconName() {
  const t = useT();
  return (
    <span className="flex-1 min-w-0 -ml-2 h-5 flex flex-wrap overflow-hidden select-none text-title-widget text-text">
      {/* 폭 0짜리 첫 항목: 이름이 안 들어가면 이 항목만 첫 줄에 남고 이름은 둘째 줄로 내려가 보이지 않는다 */}
      <span aria-hidden className="w-0 h-5" />
      <span className="pl-2 h-5 whitespace-nowrap">{t('투네이션 리모컨')}</span>
    </span>
  );
}
