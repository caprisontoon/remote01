// 다국어: 소스에서 한국어 UI 문구를 뽑아, 언어별 사전(src/locales/*.ts)에 빠진 문구를 알려 준다.
//   node scripts/i18n-extract.cjs            → 빠진 문구 수와 목록
//   node scripts/i18n-extract.cjs out.json   → 전체 문구를 out.json으로 (번역 맡길 때)
// 문자열·JSX 글자·템플릿 문자열(${…} → {0},{1}…)을 모은다. 연동 기록(note·record)과 코드 주석은 뺀다.
const ts = require('typescript');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const HAS_KO = /[가-힣]/;
const files = [];
const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); const st = fs.statSync(p);
  if (st.isDirectory()) { if (!/admin|node_modules/.test(f)) walk(p); }
  else if (/\.(tsx?|)$/.test(f) && /\.tsx?$/.test(f) && !/\.test\.|mockData|\.d\.ts/.test(f)) files.push(p); } };
walk(path.join(ROOT, 'src')); walk(path.join(ROOT, 'electron'));
const exact = new Map(), pattern = new Map();
const add = (m, k, f) => { k = k.replace(/\s+/g, ' ').trim(); if (!k || !HAS_KO.test(k)) return; if (!m.has(k)) m.set(k, new Set()); m.get(k).add(path.relative(ROOT, f)); };
// 연동 기록 전용(화면에 안 나오는) 호출은 뺀다
const SKIP_CALLS = /^(note|record|console\.\w+|this\.record|this\.note|log|this\.log|ctx\.log|this\.ctx\.log|srv\.note|this\.srv\.note|logWindow)$/;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const inSkip = (n) => { for (let p = n.parent; p; p = p.parent) { if (ts.isCallExpression(p)) { const e = p.expression.getText(sf).replace(/\?\./g, '.'); if (SKIP_CALLS.test(e) || /\.note$|\.record$/.test(e)) return true; } if (ts.isImportDeclaration(p)) return true; } return false; };
  const visit = (n) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) { if (HAS_KO.test(n.text) && !inSkip(n)) { for (const line of n.text.split('\n')) add(exact, line, f); } }
    else if (ts.isTemplateExpression(n)) { if (HAS_KO.test(n.getText(sf)) && !inSkip(n)) {
      let s = n.head.text; n.templateSpans.forEach((sp, i) => { s += `{${i}}` + sp.literal.text; });
      for (const line of s.split('\n')) { if (/\{\d+\}/.test(line)) add(pattern, line, f); else add(exact, line, f); }
      // 조각(JSX가 아닌 템플릿 조각도 화면에 따로 나올 수 있음)은 패턴으로 충분
    } }
    // JSX 글자의 &gt; 같은 기호 이름은 화면에서 > 로 그려지므로 바꿔 둔다
    else if (ts.isJsxText(n)) { if (HAS_KO.test(n.text)) add(exact, n.text.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&'), f); }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
const bad = (k) => k.startsWith('//') || k.startsWith('/*') || k.startsWith('*') || k.includes('$1$2') || k.startsWith('<span');
const keys = [...new Set([...exact.keys(), ...pattern.keys()])].filter((k) => !bad(k)).sort();
if (process.argv[2]) {
  fs.writeFileSync(process.argv[2], JSON.stringify(keys, null, 0));
  console.log('문구', keys.length, '→', process.argv[2]);
} else {
  for (const lang of ['en', 'ja', 'zh-TW', 'zh-CN']) {
    const src = fs.readFileSync(path.join(ROOT, 'src/locales', lang + '.ts'), 'utf8');
    const dict = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));
    const missing = keys.filter((k) => !(k in dict));
    console.log(`${lang}: 빠진 문구 ${missing.length}개`);
    for (const k of missing.slice(0, 30)) console.log('  ', k);
  }
}
