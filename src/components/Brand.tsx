// 투네이션 로고 (토큰 문서 §6 [v1.2]).
// 원본(docs/design/brand/)은 5000px 안팎이라, 앱에는 높이 64px(심볼)·96px(로고)로 줄인 사본(src/assets/brand/)을 쓴다.
// 테마가 다크면 -dark 파일, 라이트면 일반 파일. CSS로 로고를 그리지 않는다.
import { useSettings } from '../lib/hooks';
import logoEn96 from '../assets/brand/toonation-logo-primary-96.png';
import logoEnDark96 from '../assets/brand/toonation-logo-primary-dark-96.png';
import logoKr96 from '../assets/brand/toonation-logo-primary-kr-96.png';
import logoKrDark96 from '../assets/brand/toonation-logo-primary-kr-dark-96.png';
import remoconIcon from '../assets/brand/remocon-icon-96.png';
import symbol64 from '../assets/brand/toonation-symbol-64.png';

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
  return <img src={remoconIcon} alt="TOONA 리모컨" width={size} height={size} className="block shrink-0 select-none" draggable={false} />;
}

/** 심볼(＋○○)만. 위젯 독립창 제목처럼 작은 자리에 쓴다. 왼쪽 원이 반투명이라 다크·라이트 공용. */
export function Symbol({ height = 12, className = '' }: { height?: number; className?: string }) {
  return <img src={symbol64} alt="toonation" style={{ height }} className={`block w-auto select-none ${className}`} draggable={false} />;
}
