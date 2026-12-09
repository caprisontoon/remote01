// 화면 글자 번역: 그려진 화면(DOM)을 지켜보다가 한국어 글자를 고른 언어로 바꿔 쓴다. 번역 규칙·사전은 i18n.ts.
//
// 어떻게 동작하나
//   - main.tsx가 앱 시작 때 installDomTranslation()을 한 번 부른다.
//   - MutationObserver가 document.body 아래의 변화(노드 추가·글자 변경·속성 변경)를 받아,
//     한글이 든 텍스트 노드와 title·aria-label·placeholder·alt 속성을 translate()로 바꿔 쓴다.
//   - React가 다시 그리면서 한국어 원문을 다시 써 넣으면 그 변화도 관찰되므로 곧바로 다시 번역된다.
//   - 노드마다 "원문"과 "우리가 써 넣은 번역"을 WeakMap에 기억한다.
//       · 지금 값 == 우리가 쓴 번역 → 우리가 일으킨 변화이니 무시 (무한 반복 방지)
//       · 그 밖의 값 → React(또는 다른 코드)가 쓴 새 원문으로 보고 다시 번역
//     언어를 바꾸면 기억한 원문으로 되돌린 뒤 새 언어로 다시 번역하고, 한국어로 돌아가면 원문만 남는다.
//     WeakMap이라 화면에서 사라진 노드의 기록은 저절로 지워진다.
//
// 번역하지 않는 곳
//   - translate="no"가 붙은 요소 안: 후원 메시지·닉네임·채팅처럼 시청자·크리에이터가 쓴 글. 새 화면에서 이런 글을 그릴 때 꼭 붙인다.
//   - script·style·textarea, 편집 중인 요소(contentEditable): 입력값을 바꾸면 안 되므로.
//   - 한글이 없는 글자: 숫자·영어는 그대로.
import { settingsStore } from '../state/app';
import type { Language } from '../types';
import { LANGUAGES, translate } from './i18n';

/** 번역하는 속성 (보이는 글자 외에 툴팁·읽어 주기·입력 안내·대체 글자) */
const ATTRS = ['title', 'aria-label', 'placeholder', 'alt'] as const;
const HAS_KO = /[가-힣]/;

/** 지금 화면에 적용한 언어 */
let lang: Language = 'ko';
/** 노드별 원문과 우리가 쓴 번역 (우리가 쓴 값이면 원문을 덮어쓰지 않는다) */
const textOrig = new WeakMap<Text, string>();
const textShown = new WeakMap<Text, string>();
const attrOrig = new WeakMap<Element, Map<string, string>>();
const attrShown = new WeakMap<Element, Map<string, string>>();

/** 번역하지 않을 곳인지: 자신이나 조상에 translate="no"·입력 요소가 있으면 건너뛴다 */
function skipped(el: Element | null): boolean {
  for (let e = el; e; e = e.parentElement) {
    if (e.getAttribute('translate') === 'no') return true;
    const tag = e.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || (e as HTMLElement).isContentEditable) return true;
  }
  return false;
}

/** 텍스트 노드 하나 번역 */
function doText(n: Text) {
  const v = n.nodeValue ?? '';
  if (textShown.get(n) === v) return; // 우리가 쓴 번역
  if (!HAS_KO.test(v)) {
    textOrig.delete(n);
    return;
  }
  if (skipped(n.parentElement)) return;
  textOrig.set(n, v);
  const t = translate(v, lang);
  if (t !== v) {
    textShown.set(n, t);
    n.nodeValue = t;
  } else textShown.delete(n);
}

/** 요소의 속성 하나 번역 (doText와 같은 규칙) */
function doAttr(el: Element, name: string) {
  const v = el.getAttribute(name);
  if (v == null) return;
  const shown = attrShown.get(el);
  if (shown?.get(name) === v) return;
  if (!HAS_KO.test(v) || skipped(el)) {
    attrOrig.get(el)?.delete(name);
    return;
  }
  const orig = attrOrig.get(el) ?? new Map<string, string>();
  orig.set(name, v);
  attrOrig.set(el, orig);
  const t = translate(v, lang);
  if (t !== v) {
    const s = shown ?? new Map<string, string>();
    s.set(name, t);
    attrShown.set(el, s);
    el.setAttribute(name, t);
  }
}

/** 새로 붙은 노드와 그 아래 전체를 번역 */
function walk(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) return doText(root as Text);
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE) for (const a of ATTRS) doAttr(root as Element, a);
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) doText(n as Text);
    else for (const a of ATTRS) if ((n as Element).hasAttribute(a)) doAttr(n as Element, a);
  }
}

/** 언어를 바꿀 때: 원문으로 되돌린 뒤 새 언어로 다시 번역 */
function retranslateAll() {
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n: Node | null = document.body; n; n = tw.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = n as Text;
      const orig = textOrig.get(t);
      if (orig !== undefined && textShown.get(t) === t.nodeValue) {
        textShown.delete(t);
        t.nodeValue = orig;
      }
      doText(t);
    } else {
      const el = n as Element;
      const orig = attrOrig.get(el);
      const shown = attrShown.get(el);
      if (orig && shown) {
        for (const [name, v] of orig) if (shown.get(name) === el.getAttribute(name)) el.setAttribute(name, v);
        shown.clear();
      }
      for (const a of ATTRS) if (el.hasAttribute(a)) doAttr(el, a);
    }
  }
  if (titleOrig) document.title = translate(titleOrig, lang);
}

/** 창 제목(document.title) 원문. <title>은 body 밖이라 따로 지켜본다 */
let titleOrig = '';

/** 앱 시작 때 한 번: 화면 지켜보기를 시작하고, 설정의 언어가 바뀌면 화면 전체를 다시 번역한다 */
export function installDomTranslation() {
  if (typeof document === 'undefined' || !document.body) return;
  const apply = (next: Language) => {
    document.documentElement.lang = LANGUAGES.find((l) => l.value === next)?.html ?? 'ko';
    if (next === lang) return;
    lang = next;
    retranslateAll();
  };
  const obs = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') doText(m.target as Text);
      else if (m.type === 'attributes') doAttr(m.target as Element, m.attributeName!);
      else m.addedNodes.forEach(walk);
    }
  });
  obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
  // 창 제목
  titleOrig = document.title;
  new MutationObserver(() => {
    const v = document.title;
    if (v !== translate(titleOrig, lang)) {
      titleOrig = v;
      const t = translate(v, lang);
      if (t !== v) document.title = t;
    }
  }).observe(document.querySelector('title') ?? document.head, { childList: true, characterData: true, subtree: true });
  apply(settingsStore.get().language ?? 'ko');
  settingsStore.subscribe(() => apply(settingsStore.get().language ?? 'ko'));
}
