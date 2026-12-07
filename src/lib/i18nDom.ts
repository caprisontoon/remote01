import { settingsStore } from '../state/app';
import type { Language } from '../types';
import { LANGUAGES, translate } from './i18n';

/**
 * 화면 글자 번역: 그려진 글자(텍스트 노드)와 title·aria-label·placeholder·alt를 고른 언어로 바꾼다.
 * React가 글자를 다시 쓰면(한국어 원문) 곧바로 다시 번역한다. 한국어로 돌아가면 원문으로 되돌린다.
 * 후원 메시지·닉네임·채팅처럼 시청자가 쓴 글자는 translate="no" 안에 두어 번역하지 않는다.
 */
const ATTRS = ['title', 'aria-label', 'placeholder', 'alt'] as const;
const HAS_KO = /[가-힣]/;

let lang: Language = 'ko';
/** 노드별 원문과 우리가 쓴 번역 (우리가 쓴 값이면 원문을 덮어쓰지 않는다) */
const textOrig = new WeakMap<Text, string>();
const textShown = new WeakMap<Text, string>();
const attrOrig = new WeakMap<Element, Map<string, string>>();
const attrShown = new WeakMap<Element, Map<string, string>>();

function skipped(el: Element | null): boolean {
  for (let e = el; e; e = e.parentElement) {
    if (e.getAttribute('translate') === 'no') return true;
    const tag = e.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || (e as HTMLElement).isContentEditable) return true;
  }
  return false;
}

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

let titleOrig = '';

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
