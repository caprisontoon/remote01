// 다국어 (한국어 · English · 日本語 · 繁體中文 · 简体中文) — 번역 규칙과 사전.
//
// ■ 한국어 문구가 곧 키다
//   코드에는 화면 글자를 한국어로 그대로 쓴다. 언어별 사전(src/locales/*.ts)은 { "한국어 문구": "번역" } 모양이고,
//   사전에 없는 문구는 한국어 그대로 보인다(깨지지 않고 번역만 빠진다).
//
// ■ 대부분은 화면에서 바로 바꾼다 (i18nDom.ts)
//   컴포넌트마다 t()로 감싸지 않아도 되게, 그려진 글자(텍스트 노드와 title·aria-label·placeholder·alt)를
//   i18nDom.ts가 지켜보다가 이 파일의 translate()로 바꿔 쓴다.
//   useT()는 화면 번역만으로 안 되는 곳에서만 쓴다 — 예: 글자를 이어 붙여 한 덩어리로 만드는 곳(Dock 상태 표시),
//   번역된 글자로 폭을 계산하는 곳, 한 텍스트 노드 안에 고정 글자와 값이 섞이는 곳.
//
// ■ 값이 들어가는 문구: {0}, {1} 자리 표시
//   `${n}분`처럼 템플릿 문자열로 만든 글자는 사전에 "{0}분"으로 등록된다. 화면의 "3분"을 정규식으로 맞춰 보고
//   자리 값(3)을 번역문의 {0} 자리에 넣는다. 자리 값이 한국어면 그 값도 사전에서 찾아 번역한다.
//
// ■ "강한 패턴" 규칙 (strong)
//   "{0}분" 같은 짧은 패턴은 아무 글자에나 맞는다 — 시청자가 쓴 "오늘 기분"도 "{0}분"에 맞아 엉뚱하게 바뀔 수 있다.
//   그래서 자리 값이 사전에 없는 한국어(닉네임·제목·후원 메시지 등)일 때는,
//   고정 글자(자리 표시 밖)에 한글이 3자 이상 있는 패턴(strong)만 그 값을 그대로 둔 채 번역한다.
//   (예: "{0} 채팅에 연결되었습니다."는 강한 패턴이라 {0}이 사전에 없는 한국어여도 번역되고,
//    "{0}개월"·"{0} 볼륨"은 약한 패턴(고정 한글 2자)이라 {0}이 숫자이거나 사전에 있는 문구일 때만 번역된다)
//
// ■ 새 문구를 넣는 법
//   1) 코드에 한국어로 쓴다.
//   2) node scripts/i18n-extract.cjs 를 실행하면 언어별로 사전에 빠진 문구를 알려 준다 (주석·연동 기록용 문구는 빼고 모은다).
//   3) src/locales/en.ts · ja.ts · zh-TW.ts · zh-CN.ts에 번역을 넣는다.
//   시청자·크리에이터가 쓴 글(닉네임·메시지·채팅 등)은 번역하면 안 되므로 그 요소에 translate="no"를 붙인다.
import { settingsStore } from '../state/app';
import { useStore } from '../state/store';
import type { Language } from '../types';
import en from '../locales/en';
import ja from '../locales/ja';
import zhTW from '../locales/zh-TW';
import zhCN from '../locales/zh-CN';

/** 고를 수 있는 언어. html = <html lang> 값 (글꼴·줄바꿈을 브라우저가 언어에 맞게 고르도록) */
export const LANGUAGES: { value: Language; label: string; html: string }[] = [
  { value: 'ko', label: '한국어', html: 'ko' },
  { value: 'en', label: 'English', html: 'en' },
  { value: 'ja', label: '日本語', html: 'ja' },
  { value: 'zh-TW', label: '繁體中文', html: 'zh-Hant' },
  { value: 'zh-CN', label: '简体中文', html: 'zh-Hans' },
];

const DICTS: Record<Exclude<Language, 'ko'>, Record<string, string>> = { en, ja, 'zh-TW': zhTW, 'zh-CN': zhCN };

/**
 * 자리 표시가 있는 사전 항목 하나를 정규식으로 바꾼 것.
 * order: 정규식의 n번째 묶음이 몇 번 자리({0}·{1}…)인지 — 언어에 따라 번역문의 자리 순서가 바뀔 수 있어서
 * strong: 고정 글자(자리 표시 밖)에 한글이 3자 이상 — 이런 패턴만 사전에 없는 한글 값(닉네임·제목 등)을 받아들인다
 */
type Pattern = { re: RegExp; order: number[]; out: string; strong: boolean };
/** 언어별로 처음 한 번만 만든다 */
const patternCache = new Map<Language, Pattern[]>();

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "{0}님의 {1}원" 같은 키를 정규식으로 (/^(.+?)님의 (.+?)원$/) */
function patternsOf(lang: Exclude<Language, 'ko'>): Pattern[] {
  const hit = patternCache.get(lang);
  if (hit) return hit;
  const list: Pattern[] = [];
  for (const [key, out] of Object.entries(DICTS[lang])) {
    if (!/\{\d+\}/.test(key)) continue;
    const order: number[] = [];
    const body = key
      .split(/(\{\d+\})/)
      .map((part) => {
        const m = /^\{(\d+)\}$/.exec(part);
        if (!m) return escapeRe(part);
        order.push(Number(m[1]));
        return '(.+?)';
      })
      .join('');
    const fixedKo = key.replace(/\{\d+\}/g, '').match(/[가-힣]/g)?.length ?? 0;
    // " – " 같은 구분 기호가 있는 패턴("{0} – 성공")도 일반 문장과 헷갈릴 일이 적어 강한 패턴으로 본다
    const separated = /[–·]/.test(key.replace(/\{\d+\}/g, ''));
    list.push({ re: new RegExp(`^${body}$`, 's'), order, out, strong: fixedKo >= 3 || separated });
  }
  // 글자가 많이 고정된(구체적인) 패턴부터
  list.sort((a, b) => b.re.source.length - a.re.source.length);
  patternCache.set(lang, list);
  return list;
}

const HAS_KO = /[가-힣]/;

/**
 * 문구 하나를 번역. 앞뒤 공백은 그대로 두고, 없으면 원문.
 * 1) 사전에 그대로 있으면 그 번역  2) 없으면 자리 표시 패턴을 구체적인 것부터 맞춰 본다.
 * vars: useT()로 부를 때 {name} 같은 이름 자리를 값으로 채운다 (번역 뒤에 채우므로 값은 번역되지 않는다)
 */
export function translate(text: string, lang: Language, vars?: Record<string, string | number>): string {
  // 여러 줄이면 줄마다 (줄바꿈을 지키려고)
  if (text.includes('\n')) return text.split('\n').map((line) => translate(line, lang, vars)).join('\n');
  let out = text;
  if (lang !== 'ko' && HAS_KO.test(text)) {
    const lead = /^\s*/.exec(text)![0];
    const trail = /\s*$/.exec(text)![0];
    const core = text.trim().replace(/\s+/g, ' ');
    const dict = DICTS[lang];
    const exact = dict[core];
    if (exact !== undefined) out = lead + exact + trail;
    else {
      for (const p of patternsOf(lang)) {
        const m = p.re.exec(core);
        if (!m) continue;
        // 자리 값: 숫자 등 한글이 없으면 그대로, 사전에 있는 한글 문구면 번역.
        // 사전에 없는 한글(시청자 글 등)은 고정 글자가 충분한 패턴에서만 받는다 — "{0}분"이 "오늘 기분"을 바꾸지 않게
        const vals: string[] = [];
        let ok = true;
        for (let i = 0; i < p.order.length; i++) {
          const v = m[i + 1];
          if (!HAS_KO.test(v)) vals.push(v);
          else {
            const tv = translate(v, lang);
            if (tv !== v) vals.push(tv);
            else if (p.strong) vals.push(v);
            else {
              ok = false;
              break;
            }
          }
        }
        if (!ok) continue;
        out = lead + p.out.replace(/\{(\d+)\}/g, (_, n) => {
          const i = p.order.indexOf(Number(n));
          return i >= 0 ? vals[i] : '';
        }) + trail;
        break;
      }
    }
  }
  if (vars) out = out.replace(/\{(\w+)\}/g, (s, k) => (k in vars ? String(vars[k]) : s));
  return out;
}

/** 컴포넌트 안에서 직접 번역할 때: const t = useT(); t('설정'). 언어를 바꾸면 다시 그려진다 */
export function useT() {
  const lang = useStore(settingsStore, (s) => s.language);
  return (text: string, vars?: Record<string, string | number>) => translate(text, lang, vars);
}
